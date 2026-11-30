// pnpm cli investigate <name or QID> --source <url|paste> <URL or file> [--source ...] [--label <名前>] [--dry-run]
// 人物を1人に決め、出典を調べる（docs/spec/api.md#cli）。--dry-run では、候補の選択と見積もりまで（LLMは呼ばず、DBにも書かない）
import { budgetStatus, withinBudget } from "../../app/usecases/budget.ts";
import { addSeed } from "../../app/usecases/entities.ts";
import {
  type InvestigationDeps,
  type JobSummary,
  type PlannedSource,
  planSources,
  totalEstimateUsd,
} from "../../app/usecases/investigate.ts";
import { InvestigationQueue } from "../../app/usecases/job-queue.ts";
import { lookupPerson, materializePerson, namesOf } from "../../app/usecases/people.ts";
import type { InvestigationSource } from "../../app/usecases/sources.ts";
import { budgetLines } from "./budget.ts";
import { errorMessage, fmt, personLine, unresolvedLines, yen } from "./format.ts";

export type InvestigateCommandDeps = {
  investigation: InvestigationDeps;
  readText(path: string): string;
  out(line: string): void;
  /** LLM を呼ぶ前に確かめる（API キーがなければ理由を返す） */
  checkLlmReady(): string | null;
};

export const INVESTIGATE_USAGE =
  "使い方: pnpm cli investigate <名前 か QID> --source <url|paste> <URL かファイル> [--source ...] [--label <名前>] [--dry-run]";

type ParsedArgs =
  | { ok: true; query: string; sources: ParsedSource[]; dryRun: boolean }
  | { ok: false; message: string };
type ParsedSource = { kind: "url" | "paste"; target: string; label: string | null };

export function parseInvestigateArgs(args: readonly string[]): ParsedArgs {
  const words: string[] = [];
  const sources: ParsedSource[] = [];
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--dry-run") dryRun = true;
    else if (a === "--source") {
      const kind = args[++i];
      const target = args[++i];
      if (kind !== "url" && kind !== "paste") {
        return { ok: false, message: "--source には url か paste を指定してください" };
      }
      if (target === undefined)
        return { ok: false, message: "--source のあとに URL かファイルがありません" };
      sources.push({ kind, target, label: null });
    } else if (a === "--label") {
      const label = args[++i];
      const last = sources.at(-1);
      if (label === undefined || !last)
        return { ok: false, message: "--label は --source のあとに書いてください" };
      last.label = label;
    } else if (a.startsWith("--")) return { ok: false, message: `不明なオプション: ${a}` };
    else words.push(a);
  }
  const query = words.join(" ").trim();
  if (query === "") return { ok: false, message: "人物の名前か QID がありません" };
  if (sources.length === 0) return { ok: false, message: "--source がありません" };
  return { ok: true, query, sources, dryRun };
}

function toSource(s: ParsedSource, deps: InvestigateCommandDeps): InvestigationSource {
  if (s.kind === "url") return { kind: "url", url: s.target };
  return { kind: "paste", text: deps.readText(s.target), label: s.label ?? s.target };
}

export async function runInvestigateCommand(
  args: readonly string[],
  deps: InvestigateCommandDeps,
): Promise<number> {
  const parsed = parseInvestigateArgs(args);
  if (!parsed.ok) {
    deps.out(parsed.message);
    deps.out(INVESTIGATE_USAGE);
    return 2;
  }
  const inv = deps.investigation;
  let sources: InvestigationSource[];
  try {
    sources = parsed.sources.map((s) => toSource(s, deps));
  } catch (e) {
    deps.out(`ファイルを読めませんでした（${errorMessage(e)}）`);
    return 1;
  }

  let found: Awaited<ReturnType<typeof lookupPerson>>;
  try {
    found = await lookupPerson(inv, parsed.query);
  } catch (e) {
    deps.out(`人物を探せませんでした（${errorMessage(e)}）`);
    return 1;
  }
  const unresolved = unresolvedLines(parsed.query, found);
  if (unresolved || found.kind === "ambiguous" || found.kind === "not_found") {
    for (const line of unresolved ?? []) deps.out(line);
    return 1;
  }

  if (parsed.dryRun) {
    deps.out("調査の見積もり（--dry-run: LLMは呼ばず、DBにも書きません）");
    deps.out(personLine(found));
    const planned = await planSources(inv, namesOf(inv, found), sources);
    return printPlan(planned, inv, deps.out);
  }

  const notReady = deps.checkLlmReady();
  if (notReady) {
    deps.out(notReady);
    return 1;
  }
  const entity = materializePerson(inv, found);
  if (!entity.seedAt) {
    addSeed(inv, entity.id);
    deps.out(`起点に追加しました: ${entity.displayName}`);
  }
  const queue = new InvestigationQueue(inv);
  const stuck = queue.recoverInterrupted();
  if (stuck > 0) deps.out(`前回、途中で終わったジョブを ${stuck} 件 failed にしました`);
  const job = queue.submit({ entityId: entity.id, sources });
  await queue.drain();
  const summary = queue.result(job.id);
  if (!summary) throw new Error(`ジョブ ${job.id} が実行されませんでした`);
  printSummary(summary, inv, deps.out);
  return summary.state === "done" ? 0 : 1;
}

function printPlan(
  planned: PlannedSource[],
  inv: InvestigationDeps,
  out: (line: string) => void,
): number {
  const rate = inv.budget.yenPerUsd;
  planned.forEach((p, i) => {
    out(`出典${i + 1}: ${p.label}`);
    if (!p.ok) {
      out(`  ${p.message}`);
      return;
    }
    const { plan, source } = p;
    // 貼り付けの名前（--label）は出典の行に出ているので、題名としては出さない
    const title = source.title && source.title !== p.label ? `題名: ${source.title}。` : "";
    out(
      `  ${title}本文: ${fmt(plan.bodyTokens.before)}トークン${source.fromCache ? "（取得済みの本文を使う）" : ""}`,
    );
    if (p.cached) out("  同じ本文の抽出がキャッシュにあるため、LLMを呼びません: 0円");
    else if (plan.request === null) out("  該当する段落がないため、LLMを呼びません: 0円");
    else
      out(
        `  送り方: ${plan.prefilter.mode === "full" ? "丸ごと" : "事前フィルタ"}。見積もり: ${yen(p.estimateUsd, rate)}`,
      );
  });
  const total = totalEstimateUsd(planned);
  const status = budgetStatus(inv);
  out(`合計の見積もり: ${yen(total, rate)}（出力が上限まで出た場合）`);
  for (const line of budgetLines(status)) out(line);
  out(
    withinBudget(status, total, inv.budget)
      ? "予算の範囲内です。--dry-run を外すと実行します。"
      : "予算が足りないため、実行しても budget_exceeded になります。",
  );
  return planned.every((p) => p.ok) ? 0 : 1;
}

const KIND_LABEL = {
  extracted: "抽出した",
  cached: "キャッシュを使った",
  skipped: "該当する段落がなかった",
  failed: "失敗した",
} as const;

function printSummary(s: JobSummary, inv: InvestigationDeps, out: (line: string) => void): void {
  const rate = inv.budget.yenPerUsd;
  out(`ジョブ ${s.jobId}: ${s.state}`);
  for (const src of s.sources) {
    out(`  ${src.label}: ${KIND_LABEL[src.kind]}（費用 ${yen(src.costUsd, rate)}）`);
    if (src.kind === "failed") out(`    ${src.message}`);
    else {
      out(
        `    保存した根拠 ${src.recorded}・名寄せ待ち ${src.pending}・保存済み ${src.duplicates}・引用が見つからず捨てた ${src.dropped}・ほかの人の発言 ${src.otherSpeakers}`,
      );
    }
  }
  if (s.state !== "done" && s.error) out(`  理由: ${s.error.split("\n")[0]}`);
  out(`見積もり ${yen(s.estimateUsd, rate)}・実費 ${yen(s.costUsd, rate)}`);
  out(`今月の残額: ${budgetStatus(inv).remainingYen.toFixed(2)}円`);
}
