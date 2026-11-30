import { describe, expect, it } from "vitest";
import { defaultSettings } from "./settings.ts";

describe("defaultSettings", () => {
  it(".env がなければ初期値（500円・150円/$・Haiku）", () => {
    expect(defaultSettings({})).toEqual({
      model: "claude-haiku-5-5",
      yenPerUsd: 150,
      monthlyLimitYen: 500,
      showPastLike: false,
      bookLink: "amazon",
      musicLink: "spotify",
      filmLink: null,
    });
  });

  it(".env の予算と為替を既定値にする", () => {
    const s = defaultSettings({ MONTHLY_BUDGET_YEN: "300", YEN_PER_USD: "140" });
    expect([s.monthlyLimitYen, s.yenPerUsd]).toEqual([300, 140]);
  });
});
