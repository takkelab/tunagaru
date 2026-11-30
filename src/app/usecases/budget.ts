// 当月の予算（docs/spec/data.md#予算）。「当月」は Asia/Tokyo で区切る
import {
  type BudgetSettings,
  canStartJob,
  remainingYen,
  tokyoMonthOf,
} from "../../domain/budget.ts";
import type { Clock } from "../ports/clock.ts";
import type { CostRepo, JobRepo } from "../ports/jobs.ts";
import { parseJobResult } from "./job-result.ts";

export type BudgetStatus = {
  month: string;
  limitYen: number;
  settledUsd: number;
  settledYen: number;
  remainingYen: number;
  yenPerUsd: number;
};

export function budgetStatus(deps: {
  repo: CostRepo;
  clock: Clock;
  budget: BudgetSettings;
}): BudgetStatus {
  const month = tokyoMonthOf(deps.clock.now().getTime());
  const settledUsd = deps.repo.sumCosts(
    "settled",
    new Date(month.startMs).toISOString(),
    new Date(month.endMs).toISOString(),
  );
  return {
    month: month.label,
    limitYen: deps.budget.monthlyLimitYen,
    settledUsd,
    settledYen: settledUsd * deps.budget.yenPerUsd,
    remainingYen: remainingYen(settledUsd, deps.budget),
    yenPerUsd: deps.budget.yenPerUsd,
  };
}

/** 今の使用額に、この見積もりを足しても上限以内か（ジョブを始めるときと同じ判定） */
export function withinBudget(
  status: Pick<BudgetStatus, "settledUsd">,
  estimateUsd: number,
  budget: BudgetSettings,
): boolean {
  return canStartJob(status.settledUsd, estimateUsd, budget);
}

export type BudgetView = {
  month: string;
  limitJpy: number;
  settledJpy: number;
  reservedJpy: number;
  remainingJpy: number;
  /** 為替レート（円/$） */
  rate: number;
  /** 当月に終わった調査1回あたりの実費。まだなければ null */
  avgPerJobJpy: number | null;
  /** 当月に終わった調査の出典のうち、抽出のキャッシュを再利用した割合（LLM を呼んだ出典との比）。まだなければ null */
  cacheHitRate: number | null;
};

/** S8 の予算の表示（docs/spec/api.md の GET /api/budget） */
export function budgetView(deps: {
  repo: CostRepo & JobRepo;
  clock: Clock;
  budget: BudgetSettings;
}): BudgetView {
  const status = budgetStatus(deps);
  const month = tokyoMonthOf(deps.clock.now().getTime());
  const from = new Date(month.startMs).toISOString();
  const to = new Date(month.endMs).toISOString();
  const rate = deps.budget.yenPerUsd;
  const reservedJpy = deps.repo.sumCosts("reserved", from, to) * rate;

  const finished = deps.repo.listJobsCreatedBetween(from, to).flatMap((job) => {
    const result =
      job.state === "done" || job.state === "failed" ? parseJobResult(job.resultJson) : null;
    return result ? [{ job, result }] : [];
  });
  const costs = finished.map(({ job }) =>
    deps.repo
      .listCostsByJob(job.id)
      .filter((c) => c.state === "settled")
      .reduce((n, c) => n + c.usd, 0),
  );
  const kinds = finished.flatMap(({ result }) => result.sources.map((s) => s.kind));
  const cached = kinds.filter((k) => k === "cached").length;
  const extracted = kinds.filter((k) => k === "extracted").length;
  return {
    month: status.month,
    limitJpy: status.limitYen,
    settledJpy: status.settledYen,
    reservedJpy,
    remainingJpy: status.remainingYen - reservedJpy,
    rate,
    avgPerJobJpy:
      costs.length === 0 ? null : (costs.reduce((n, c) => n + c, 0) / costs.length) * rate,
    cacheHitRate: cached + extracted === 0 ? null : cached / (cached + extracted),
  };
}
