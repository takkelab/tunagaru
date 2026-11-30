// 調査（docs/spec/data.md#キャッシュ、#予算）。出典ごとに本文を用意し、キャッシュがなければ抽出し、名寄せして保存する。
// ジョブを始める前に予算を確かめ、LLMを呼んだら、すぐに実費を settled として記録する（失敗しても残るように）
import { type BudgetSettings, canStartJob } from "../../domain/budget.ts";
import { EXTRACTION_PROMPT_VERSION } from "../../domain/extraction-prompt.ts";
import { runOutputPathOf } from "../../domain/source-doc.ts";
import type { ExtractedStatement, ExtractionOutput } from "../../domain/statement.ts";
import type { JobRecord } from "../ports/jobs.ts";
import type { LlmClient, OutputFormat } from "../ports/llm.ts";
import { budgetStatus } from "./budget.ts";
import {
  type ExtractionPlan,
  type ExtractionSettings,
  extractLikes,
  type LocatedStatements,
  locateStatements,
  planExtraction,
} from "./extract.ts";
import { subjectNamesOf } from "./people.ts";
import { recordStatement } from "./record-statement.ts";
import type { ResolutionDeps } from "./resolve-entity.ts";
import {
  describeSource,
  type InvestigationSource,
  type JobSource,
  type PreparedSource,
  persistSource,
  prepareSource,
  type SourceDeps,
} from "./sources.ts";

export type InvestigationDeps = ResolutionDeps &
  SourceDeps & {
    llm: LlmClient;
    output: OutputFormat<ExtractionOutput>;
    settings: ExtractionSettings;
    budget: BudgetSettings;
  };

export type PlannedSource =
  | {
      ok: true;
      label: string;
      source: PreparedSource;
      plan: ExtractionPlan;
      /** 同じ本文・モデル・プロンプトの抽出があり、LLMを呼ばずに再利用する */
      cached: CachedOutput | null;
      /** キャッシュがあれば0 */
      estimateUsd: number;
    }
  | { ok: false; label: string; message: string };

type CachedOutput = { runId: string; statements: ExtractedStatement[] };

/** キャッシュにある抽出の出力。記録があっても出力のファイルが読めなければ、ないものとする */
function cachedOutput(deps: InvestigationDeps, contentHash: string): CachedOutput | null {
  const run = deps.repo.findRun(contentHash, deps.settings.model, EXTRACTION_PROMPT_VERSION);
  if (!run) return null;
  const text = deps.texts.read(runOutputPathOf(run.id));
  if (text === null) return null;
  const parsed = deps.output.parse(JSON.parse(text));
  return parsed.ok ? { runId: run.id, statements: parsed.value.statements } : null;
}

/** 出典ごとに本文を用意し、見積もる（DB には書かない。--dry-run と、ジョブの開始前に使う） */
export async function planSources(
  deps: InvestigationDeps,
  subjectNames: readonly string[],
  sources: readonly (InvestigationSource | JobSource)[],
): Promise<PlannedSource[]> {
  const planned: PlannedSource[] = [];
  for (const s of sources) {
    const label = describeSource(s);
    const prepared = await prepareSource(deps, s);
    if (!prepared.ok) {
      planned.push({ ok: false, label, message: prepared.message });
      continue;
    }
    const { source } = prepared;
    const plan = planExtraction(
      { kind: source.kind, title: source.title, body: source.body },
      subjectNames,
      deps.settings,
      deps.output,
    );
    const cached = cachedOutput(deps, source.contentHash);
    planned.push({
      ok: true,
      label,
      source,
      plan,
      cached,
      estimateUsd: cached ? 0 : plan.estimateUsd,
    });
  }
  return planned;
}

export function totalEstimateUsd(planned: readonly PlannedSource[]): number {
  return planned.reduce((n, p) => n + (p.ok ? p.estimateUsd : 0), 0);
}

export type SourceOutcome = {
  label: string;
  /** cached: キャッシュを再利用した。extracted: LLMを呼んだ。skipped: 該当する段落がなく呼ばなかった */
  kind: "cached" | "extracted" | "skipped" | "failed";
  costUsd: number;
  recorded: number;
  pending: number;
  duplicates: number;
  dropped: number;
  message: string | null;
};

export type JobSummary = {
  jobId: string;
  state: JobRecord["state"];
  estimateUsd: number;
  costUsd: number;
  sources: SourceOutcome[];
  error: string | null;
};

/** ジョブを1つ実行する。queued でなければ何もしない */
export async function runInvestigationJob(
  deps: InvestigationDeps,
  jobId: string,
): Promise<JobSummary> {
  const job = deps.repo.getJob(jobId);
  if (!job) throw new Error(`ジョブ ${jobId} がありません`);
  const summary: JobSummary = {
    jobId,
    state: job.state,
    estimateUsd: job.estimateUsd,
    costUsd: 0,
    sources: [],
    error: job.error,
  };
  if (job.state !== "queued") return summary;

  const finish = (state: JobRecord["state"], error: string | null): JobSummary => {
    deps.repo.updateJob(jobId, { state, error, updatedAt: deps.clock.now().toISOString() });
    return { ...summary, state, error };
  };

  try {
    const subject = deps.repo.getEntity(job.entityId);
    if (!subject) return finish("failed", `主体 ${job.entityId} がありません`);
    const names = subjectNamesOf(deps, subject.id, subject.displayName);
    const sources = JSON.parse(job.sourcesJson) as JobSource[];
    const planned = await planSources(deps, names, sources);
    summary.estimateUsd = totalEstimateUsd(planned);
    deps.repo.updateJob(jobId, {
      estimateUsd: summary.estimateUsd,
      updatedAt: deps.clock.now().toISOString(),
    });

    const budget = budgetStatus(deps);
    if (!canStartJob(budget.settledUsd, summary.estimateUsd, deps.budget)) {
      const estimateYen = summary.estimateUsd * deps.budget.yenPerUsd;
      return finish(
        "budget_exceeded",
        `今月の残額は${budget.remainingYen.toFixed(2)}円です（見積もり${estimateYen.toFixed(2)}円）`,
      );
    }
    deps.repo.updateJob(jobId, { state: "running", updatedAt: deps.clock.now().toISOString() });

    for (const p of planned) {
      // 1つの出典で例外が出ても、ほかの出典は続ける（それまでの実費は runSource の中で記録済み）
      let outcome: SourceOutcome;
      try {
        outcome = await runSource(deps, job, { id: subject.id, names }, p);
      } catch (e) {
        outcome = { ...emptyOutcome(p.label, "failed"), message: errorMessage(e) };
      }
      summary.sources.push(outcome);
      summary.costUsd += outcome.costUsd;
    }
  } catch (e) {
    return finish("failed", errorMessage(e));
  }
  const failed = summary.sources.filter((s) => s.kind === "failed");
  return failed.length === 0
    ? finish("done", null)
    : finish("failed", failed.map((s) => `${s.label}: ${s.message}`).join("\n"));
}

function emptyOutcome(label: string, kind: SourceOutcome["kind"]): SourceOutcome {
  return {
    label,
    kind,
    costUsd: 0,
    recorded: 0,
    pending: 0,
    duplicates: 0,
    dropped: 0,
    message: null,
  };
}

async function runSource(
  deps: InvestigationDeps,
  job: JobRecord,
  subject: { id: string; names: string[] },
  p: PlannedSource,
): Promise<SourceOutcome> {
  if (!p.ok) return { ...emptyOutcome(p.label, "failed"), message: p.message };
  const subjectId = subject.id;
  const doc = persistSource(deps, p.source);

  // 同じジョブの前の出典と同じ本文なら、見積もりのあとにキャッシュができている
  const cached = p.cached ?? cachedOutput(deps, p.source.contentHash);
  if (cached) {
    const located = locateStatements(p.source.body, cached.statements);
    return record(deps, subjectId, doc.id, p.source.lang, located, emptyOutcome(p.label, "cached"));
  }

  const result = await extractLikes(
    deps,
    { kind: p.source.kind, title: p.source.title, body: p.source.body },
    subject.names,
    deps.settings,
  );
  if (result.run === null) return emptyOutcome(p.label, "skipped");

  const now = deps.clock.now().toISOString();
  const runId = deps.ids.newId("run");
  const run = result.run;
  if (result.ok) {
    // 記録と出力を先に保存し、実費はその run に結びつける
    deps.texts.write(runOutputPathOf(runId), JSON.stringify({ statements: result.statements }));
  }
  deps.repo.transaction(() => {
    if (result.ok) {
      deps.repo.insertRun({
        id: runId,
        sourceDocId: doc.id,
        model: run.model,
        promptVersion: run.promptVersion,
        inputTokens: run.usage.inputTokens,
        outputTokens: run.usage.outputTokens,
        cachedInputTokens: run.usage.cacheReadInputTokens,
        costUsd: run.costUsd,
        droppedQuoteCount: result.dropped.length,
        fuzzyMatchCount: result.fuzzyMatchCount,
        createdAt: now,
      });
    }
    deps.repo.insertCost({
      id: deps.ids.newId("cost"),
      jobId: job.id,
      runId: result.ok ? runId : null,
      kind: "llm",
      usd: run.costUsd,
      state: "settled",
      createdAt: now,
    });
  });

  const base = { ...emptyOutcome(p.label, "extracted"), costUsd: run.costUsd };
  if (!result.ok)
    return { ...base, kind: "failed", message: `${result.reason}: ${result.message}` };
  return record(deps, subjectId, doc.id, p.source.lang, result, base);
}

async function record(
  deps: InvestigationDeps,
  subjectId: string,
  sourceDocId: string,
  lang: string,
  located: LocatedStatements,
  outcome: SourceOutcome,
): Promise<SourceOutcome> {
  const out = { ...outcome, dropped: located.dropped.length };
  for (const statement of located.located) {
    const r = await recordStatement(deps, { subjectId, sourceDocId, statement, lang });
    if (r.kind === "skipped_self") continue;
    if (r.duplicate) out.duplicates++;
    else if (r.kind === "pending") out.pending++;
    else out.recorded++;
  }
  return out;
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
