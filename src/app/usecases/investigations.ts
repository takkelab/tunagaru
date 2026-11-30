// 調査ジョブの受付と状態（docs/spec/api.md の POST・GET /api/investigations、docs/spec/screens.md#s6-調査ダイアログ）。
// 受け付ける前に本文を用意して見積もり、予算を超えるなら 402 にする。実行は裏で1つずつ行う
import type { JobState } from "../../domain/job.ts";
import { AppError, notFound } from "../errors.ts";
import { budgetStatus, withinBudget } from "./budget.ts";
import { type InvestigationDeps, planSources, totalEstimateUsd } from "./investigate.ts";
import type { InvestigationQueue } from "./job-queue.ts";
import { type JobStage, parseJobResult } from "./job-result.ts";
import { subjectNamesOf } from "./people.ts";
import { type InvestigationSource, persistSource } from "./sources.ts";
import { canonicalEntity, type EntitySummary, summaryOf } from "./views.ts";

export type StartedInvestigation = { jobId: string; estimateJpy: number; remainingJpy: number };

export async function startInvestigation(
  deps: InvestigationDeps,
  queue: InvestigationQueue,
  input: { entityId: string; sources: readonly InvestigationSource[] },
): Promise<StartedInvestigation> {
  if (input.sources.length === 0) throw new AppError("validation", "出典がありません");
  const { entity } = canonicalEntity(deps.repo, input.entityId);
  const names = subjectNamesOf(deps, entity.id, entity.displayName);
  const planned = await planSources(deps, names, input.sources);
  const reasons = planned.flatMap((p) => (p.ok ? [] : [`${p.label}: ${p.message}`]));
  if (reasons.length === planned.length) {
    throw new AppError("upstream_unavailable", reasons.join("\n"));
  }

  const estimateUsd = totalEstimateUsd(planned);
  const budget = budgetStatus(deps);
  const estimateJpy = estimateUsd * deps.budget.yenPerUsd;
  if (!withinBudget(budget, estimateUsd, deps.budget)) {
    throw new AppError(
      "budget_exceeded",
      `今月の残額は${budget.remainingYen.toFixed(2)}円です（見積もり${estimateJpy.toFixed(2)}円）`,
    );
  }
  // 見積もりのために取った本文を保存しておく。ジョブはこれをキャッシュとして読み、記事を取り直さない
  // （相手のサイトに2回アクセスしない。見積もりと実行で本文がずれない）
  deps.repo.transaction(() => {
    for (const p of planned) if (p.ok && p.source.kind === "url") persistSource(deps, p.source);
  });
  const job = queue.submit({ entityId: entity.id, sources: input.sources }, estimateUsd);
  // 裏で実行する。失敗はジョブの状態に記録されるので、ここでは待たない
  queue.drain().catch(() => {});
  return { jobId: job.id, estimateJpy, remainingJpy: budget.remainingYen };
}

export type InvestigationStatus = {
  id: string;
  entityId: string;
  state: JobState;
  /** 実行中の段階。実行中でなければ null */
  stage: JobStage | null;
  estimateJpy: number;
  costJpy: number;
  /** 以下は終わったジョブだけ（終わるまでは null） */
  droppedQuotes: number | null;
  newEdges: { unverified: number; pending: number } | null;
  newOverlaps: EntitySummary[] | null;
  error: string | null;
};

export function investigationStatus(
  deps: InvestigationDeps,
  queue: InvestigationQueue,
  jobId: string,
): InvestigationStatus {
  const job = deps.repo.getJob(jobId);
  if (!job) throw notFound(`ジョブ ${jobId} がありません`);
  const rate = deps.budget.yenPerUsd;
  const costUsd = deps.repo
    .listCostsByJob(jobId)
    .filter((c) => c.state === "settled")
    .reduce((n, c) => n + c.usd, 0);
  const result = parseJobResult(job.resultJson);
  const sum = (key: "dropped" | "recorded" | "pending") =>
    (result?.sources ?? []).reduce((n, s) => n + s[key], 0);
  return {
    id: job.id,
    entityId: job.entityId,
    state: job.state,
    stage: job.state === "running" ? queue.stage(jobId) : null,
    estimateJpy: job.estimateUsd * rate,
    costJpy: costUsd * rate,
    droppedQuotes: result ? sum("dropped") : null,
    newEdges: result ? { unverified: sum("recorded"), pending: sum("pending") } : null,
    newOverlaps: result
      ? result.newOverlapCreatorIds.flatMap((id) =>
          deps.repo.getEntity(id) ? [summaryOf(deps.repo, id)] : [],
        )
      : null,
    error: job.error,
  };
}
