// LLM呼び出し1回分の費用の算出。単価は設定値から引数で受け取る（docs/spec/data.md#予算）

/** 100万トークンあたりの米ドル */
export type ModelPrice = {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok: number;
  cacheWritePerMTok: number;
  /** プロンプトがこのトークン数を超えると、すべての単価に multiplier をかける（Haiku 5.5 は10万で5倍） */
  longContext: { thresholdTokens: number; multiplier: number } | null;
};

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
};

export function promptTokens(usage: TokenUsage): number {
  return usage.inputTokens + usage.cacheReadInputTokens + usage.cacheCreationInputTokens;
}

export function costUsd(usage: TokenUsage, price: ModelPrice): number {
  const long = price.longContext;
  const factor = long && promptTokens(usage) > long.thresholdTokens ? long.multiplier : 1;
  const micro =
    usage.inputTokens * price.inputPerMTok +
    usage.outputTokens * price.outputPerMTok +
    usage.cacheReadInputTokens * price.cacheReadPerMTok +
    usage.cacheCreationInputTokens * price.cacheWritePerMTok;
  return (micro * factor) / 1_000_000;
}

/**
 * 呼ぶ前の見積もり（docs/spec/data.md#予算）。
 * 送るトークン数 × 入力単価 + 出力の上限トークン数 × 出力単価。キャッシュは効かないものとして高めに見る。
 */
export function estimateUsd(
  promptTokenCount: number,
  maxOutputTokens: number,
  price: ModelPrice,
): number {
  return costUsd(
    {
      inputTokens: promptTokenCount,
      outputTokens: maxOutputTokens,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
    },
    price,
  );
}

export function usdToYen(usd: number, yenPerUsd: number): number {
  return usd * yenPerUsd;
}
