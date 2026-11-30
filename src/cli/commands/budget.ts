// pnpm cli budget [--json]
// 当月（東京時間）の使用額と残額を円で表示する（docs/spec/data.md#予算）
import { type BudgetStatus, budgetStatus } from "../../app/usecases/budget.ts";

export type BudgetCommandDeps = {
  budget: Parameters<typeof budgetStatus>[0];
  out(line: string): void;
};

export function budgetLines(s: BudgetStatus): string[] {
  return [
    `今月（${s.month}、東京時間）の予算`,
    `上限: ${s.limitYen}円（1ドル${s.yenPerUsd}円）`,
    `使用額: ${s.settledYen.toFixed(2)}円`,
    `残額: ${s.remainingYen.toFixed(2)}円`,
  ];
}

/** --json: pnpm metrics が読む形（BudgetStatus をそのまま出す） */
export function runBudgetCommand(args: readonly string[], deps: BudgetCommandDeps): number {
  const json = args.includes("--json");
  if (args.some((a) => a !== "--json")) {
    deps.out("使い方: pnpm cli budget [--json]");
    return 2;
  }
  const status = budgetStatus(deps.budget);
  if (json) deps.out(JSON.stringify(status));
  else for (const line of budgetLines(status)) deps.out(line);
  return 0;
}
