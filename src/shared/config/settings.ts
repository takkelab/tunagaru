// 設定の既定値（docs/spec/screens.md#s8-予算と設定）。S8 で変えた値は DB に保存され、こちらより優先される
import { loadBudgetConfig } from "./budget.ts";
import { DEFAULT_MODEL } from "./models.ts";

export type DefaultSettings = {
  model: string;
  yenPerUsd: number;
  monthlyLimitYen: number;
  showPastLike: boolean;
  bookLink: string | null;
  musicLink: string | null;
  filmLink: string | null;
};

/** 月の上限と為替は .env（MONTHLY_BUDGET_YEN・YEN_PER_USD）があればそれを既定値にする */
export function defaultSettings(
  env: Record<string, string | undefined> = process.env,
): DefaultSettings {
  const budget = loadBudgetConfig(env);
  return {
    model: DEFAULT_MODEL,
    yenPerUsd: budget.yenPerUsd,
    monthlyLimitYen: budget.monthlyLimitYen,
    showPastLike: false,
    // 店・配信サービスの選択肢と映画の既定値は、ステップ7で決める
    bookLink: "amazon",
    musicLink: "spotify",
    filmLink: null,
  };
}
