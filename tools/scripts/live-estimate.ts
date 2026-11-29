// pnpm test:live の見積もり。抽出のユースケースの見積もり（LLMを呼ばない）を、live で使う記事に対して出す
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { planExtraction } from "../../src/app/usecases/extract.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, YEN_PER_USD } from "../../src/shared/config/extraction.ts";
import { DEFAULT_MODEL, MODEL_PRICES } from "../../src/shared/config/models.ts";
import { extractionOutputJsonSchema } from "../../src/shared/contract/index.ts";

/** test/live/extract.live.test.ts と同じ記事 */
export const LIVE_ARTICLE = "test/fixtures/texts/synthetic-article.txt";

export function estimateLiveYen(root: string): number {
  const price = MODEL_PRICES[DEFAULT_MODEL];
  if (!price) throw new Error(`モデル ${DEFAULT_MODEL} の単価がありません`);
  const plan = planExtraction(
    { kind: "paste", title: null, body: readFileSync(join(root, LIVE_ARTICLE), "utf8") },
    ["青井"],
    { model: DEFAULT_MODEL, maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS, price },
    { jsonSchema: extractionOutputJsonSchema() },
  );
  return plan.estimateUsd * YEN_PER_USD;
}
