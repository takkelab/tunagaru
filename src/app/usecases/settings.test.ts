// 設定の保存と読み込み（docs/spec/screens.md#s8-予算と設定）
import { describe, expect, it } from "vitest";
import { movableClock } from "../__tests__/fakes.ts";
import { memoryRepo } from "../__tests__/memory-repo.ts";
import { type AppSettings, loadSettings, saveSettings, settingsBacked } from "./settings.ts";

const DEFAULTS: AppSettings = {
  model: "claude-haiku-5-5",
  yenPerUsd: 150,
  monthlyLimitYen: 500,
  showPastLike: false,
  bookLink: "amazon",
  musicLink: "spotify",
  filmLink: null,
};
const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"];
const PRICE = {
  inputPerMTok: 1,
  outputPerMTok: 2,
  cacheReadPerMTok: 0.1,
  cacheWritePerMTok: 1.25,
  longContext: null,
};

describe("設定", () => {
  it("保存がなければ既定値", () => {
    expect(loadSettings(memoryRepo(), DEFAULTS)).toEqual(DEFAULTS);
  });

  it("変えた項目だけを保存し、ほかは既定値に従う", () => {
    const repo = memoryRepo();
    const deps = { repo, clock: movableClock() };
    saveSettings(deps, DEFAULTS, { monthlyLimitYen: 300 }, MODELS);
    saveSettings(deps, DEFAULTS, { model: "claude-sonnet-5-5" }, MODELS);
    expect(JSON.parse(repo.getSetting("app") ?? "")).toEqual({
      monthlyLimitYen: 300,
      model: "claude-sonnet-5-5",
    });
    expect(loadSettings(repo, { ...DEFAULTS, yenPerUsd: 140 })).toEqual({
      ...DEFAULTS,
      yenPerUsd: 140,
      monthlyLimitYen: 300,
      model: "claude-sonnet-5-5",
    });
  });

  it.each([
    [{ model: "claude-unknown" }],
    [{ yenPerUsd: 0 }],
    [{ monthlyLimitYen: Number.NaN }],
    [{ bookLink: "" }],
  ])("不正な値は validation（%j）", (patch) => {
    const deps = { repo: memoryRepo(), clock: movableClock() };
    expect(() => saveSettings(deps, DEFAULTS, patch, MODELS)).toThrow(
      expect.objectContaining({ code: "validation" }),
    );
  });

  it.each([
    ["{ 壊れた", DEFAULTS],
    ["null", DEFAULTS],
    [
      JSON.stringify({ monthlyLimitYen: "300", showPastLike: true, old: 1 }),
      { ...DEFAULTS, showPastLike: true },
    ],
  ])("保存済みの値が壊れていれば、その項目は既定値に戻す（%s）", (json, expected) => {
    const repo = memoryRepo();
    repo.setSetting("app", json, "2026-11-29T00:00:00.000Z");
    expect(loadSettings(repo, DEFAULTS)).toEqual(expected);
  });

  it("settingsBacked は、使うたびに今の設定からモデルと予算を作る", () => {
    const repo = memoryRepo();
    const deps = settingsBacked({ repo }, DEFAULTS, { "claude-haiku-5-5": PRICE }, 1000);
    expect(deps.budget).toEqual({ monthlyLimitYen: 500, yenPerUsd: 150 });
    saveSettings({ repo, clock: movableClock() }, DEFAULTS, { monthlyLimitYen: 200 }, MODELS);
    expect(deps.budget).toEqual({ monthlyLimitYen: 200, yenPerUsd: 150 });
    expect(deps.settings).toEqual({
      model: "claude-haiku-5-5",
      maxOutputTokens: 1000,
      price: PRICE,
    });
  });
});
