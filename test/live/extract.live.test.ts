// Haiku で1回抽出する実APIのスモークテスト（pnpm test:live。docs/spec/process.md ステップ3 の完了条件6）。
// 入力は架空の記事（test/fixtures/texts/synthetic-article.txt）。費用は1円未満の見込み
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AnthropicLlmClient } from "../../src/adapters/anthropic/client.ts";
import { extractLikes } from "../../src/app/usecases/extract.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, YEN_PER_USD } from "../../src/shared/config/extraction.ts";
import { DEFAULT_MODEL, MODEL_PRICES } from "../../src/shared/config/models.ts";
import {
  extractionOutputJsonSchema,
  parseExtractionOutput,
} from "../../src/shared/contract/index.ts";

const LIVE_ARTICLE = "test/fixtures/texts/synthetic-article.txt";

describe("live: Anthropic（Haiku で1回抽出）", () => {
  it("架空の記事から「好き」を抜き出し、引用の位置が本文中に見つかる", async () => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY がありません（.env に書いてください）");
    const price = MODEL_PRICES[DEFAULT_MODEL];
    if (!price) throw new Error(`モデル ${DEFAULT_MODEL} の単価がありません`);

    const llm = new AnthropicLlmClient({
      apiKey,
      fetchImpl: (url, init) => fetch(url, init),
      prices: MODEL_PRICES,
    });
    const result = await extractLikes(
      { llm, output: { jsonSchema: extractionOutputJsonSchema(), parse: parseExtractionOutput } },
      { kind: "paste", title: null, body: readFileSync(LIVE_ARTICLE, "utf8") },
      ["青井"],
      { model: DEFAULT_MODEL, maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS, price },
    );
    if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
    const yen = (result.run?.costUsd ?? 0) * YEN_PER_USD;
    const lines = [
      `抽出: ${result.located.length}件（破棄 ${result.dropped.length}件、あいまい一致 ${result.fuzzyMatchCount}件）、実費 ${yen.toFixed(3)}円`,
      ...result.located.map(
        (s) =>
          `  ${s.subject_name} → ${s.object_name} [${s.polarity}/${s.evidence.match}] ${s.evidence.text}`,
      ),
    ];
    process.stdout.write(`${lines.join("\n")}\n`);

    expect(result.run).not.toBeNull();
    expect(yen).toBeLessThan(1);
    // 川辺みどりの段落は語を含まないが、本文を丸ごと送るので抜き出せる（ADR 0027）
    expect(result.located.map((s) => s.object_name).join(" ")).toMatch(/灯台守|白石港/);
    expect(result.located.map((s) => s.object_name)).toContain("川辺みどり");
  });
});
