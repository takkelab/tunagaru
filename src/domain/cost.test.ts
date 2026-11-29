import { describe, expect, it } from "vitest";
import {
  costUsd,
  estimateUsd,
  type ModelPrice,
  promptTokens,
  type TokenUsage,
  usdToYen,
} from "./cost.ts";

const haiku: ModelPrice = {
  inputPerMTok: 0.1,
  outputPerMTok: 0.5,
  cacheReadPerMTok: 0.1,
  cacheWritePerMTok: 0.125,
  longContext: { thresholdTokens: 100_000, multiplier: 5 },
};
const flat: ModelPrice = { ...haiku, longContext: null };
const usage = (u: Partial<TokenUsage>): TokenUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
  ...u,
});

describe("costUsd", () => {
  it.each([
    ["入力だけ", usage({ inputTokens: 1_000_000 }), flat, 0.1],
    ["出力だけ", usage({ outputTokens: 1_000_000 }), flat, 0.5],
    ["入力と出力", usage({ inputTokens: 10_000, outputTokens: 2_000 }), haiku, 0.002],
    ["キャッシュの読み", usage({ cacheReadInputTokens: 1_000_000 }), flat, 0.1],
    ["キャッシュの書き込み", usage({ cacheCreationInputTokens: 1_000_000 }), flat, 0.125],
    ["しきい値ちょうどは割増なし", usage({ inputTokens: 100_000 }), haiku, 0.01],
    [
      "しきい値を超えると全体が5倍",
      usage({ inputTokens: 100_001, outputTokens: 0 }),
      haiku,
      0.0500005,
    ],
    [
      "割増の判定はキャッシュも含める",
      usage({ inputTokens: 60_000, cacheReadInputTokens: 50_000 }),
      haiku,
      0.055,
    ],
    ["割増のないモデル", usage({ inputTokens: 200_000 }), flat, 0.02],
    ["0トークン", usage({}), haiku, 0],
  ])("%s", (_, u, price, expected) => {
    expect(costUsd(u, price)).toBeCloseTo(expected, 10);
  });
});

describe("promptTokens", () => {
  it("入力・キャッシュの読み・書きを合計する", () => {
    expect(
      promptTokens(
        usage({
          inputTokens: 1,
          cacheReadInputTokens: 2,
          cacheCreationInputTokens: 3,
          outputTokens: 9,
        }),
      ),
    ).toBe(6);
  });
});

describe("estimateUsd", () => {
  it.each([
    ["入力と出力の上限", 10_000, 4_000, haiku, 0.003],
    ["しきい値を超えると5倍", 200_000, 0, haiku, 0.1],
  ])("%s", (_, prompt, maxOutput, price, expected) => {
    expect(estimateUsd(prompt, maxOutput, price)).toBeCloseTo(expected, 10);
  });

  it("円に換算する", () => {
    expect(usdToYen(0.002, 150)).toBeCloseTo(0.3, 10);
  });
});
