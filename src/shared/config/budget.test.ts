import { describe, expect, it } from "vitest";
import { anthropicApiKey, loadBudgetConfig } from "./budget.ts";

describe("loadBudgetConfig", () => {
  it("設定がなければ初期値（500円、1ドル150円）", () => {
    expect(loadBudgetConfig({})).toEqual({ monthlyLimitYen: 500, yenPerUsd: 150 });
    expect(loadBudgetConfig({ MONTHLY_BUDGET_YEN: "" })).toEqual({
      monthlyLimitYen: 500,
      yenPerUsd: 150,
    });
  });

  it("環境変数で上限とレートを変えられる", () => {
    expect(loadBudgetConfig({ MONTHLY_BUDGET_YEN: "300", YEN_PER_USD: "140" })).toEqual({
      monthlyLimitYen: 300,
      yenPerUsd: 140,
    });
  });

  it.each(["abc", "-1", "0"])("不正な上限（%s）は、設定の名前を示して失敗する", (value) => {
    expect(() => loadBudgetConfig({ MONTHLY_BUDGET_YEN: value })).toThrow("MONTHLY_BUDGET_YEN");
  });
});

describe("anthropicApiKey", () => {
  it("空ならキーなしとみなす", () => {
    expect(anthropicApiKey({})).toBeNull();
    expect(anthropicApiKey({ ANTHROPIC_API_KEY: "  " })).toBeNull();
  });
});
