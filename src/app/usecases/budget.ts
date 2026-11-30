// 当月の予算（docs/spec/data.md#予算）。「当月」は Asia/Tokyo で区切る
import {
  type BudgetSettings,
  canStartJob,
  remainingYen,
  tokyoMonthOf,
} from "../../domain/budget.ts";
import type { Clock } from "../ports/clock.ts";
import type { CostRepo } from "../ports/jobs.ts";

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
