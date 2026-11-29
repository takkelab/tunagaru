// モデルの既定値と単価（100万トークンあたりの米ドル。2026-11 時点）。docs/spec/data.md#予算
// キャッシュの単価が公表値で確かめられていないモデルは、高めに（入力と同じ・1.25倍に）置く。

type Price = {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
  cacheWritePerMTok: number;
  longContext: { thresholdTokens: number; multiplier: number } | null;
};

export const DEFAULT_MODEL = "claude-haiku-5-5";

export const MODEL_PRICES: Record<string, Price> = {
  // プロンプトが10万トークンを超えると、単価が5倍になる
  "claude-haiku-5-5": {
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    cacheReadPerMTok: 0.1,
    cacheWritePerMTok: 0.125,
    longContext: { thresholdTokens: 100_000, multiplier: 5 },
  },
  "claude-sonnet-5-5": {
    inputPerMTok: 2,
    outputPerMTok: 10,
    cacheReadPerMTok: 0.1,
    cacheWritePerMTok: 2.5,
    longContext: null,
  },
  "claude-opus-5-5": {
    inputPerMTok: 4,
    outputPerMTok: 20,
    cacheReadPerMTok: 0.2,
    cacheWritePerMTok: 5,
    longContext: null,
  },
};
