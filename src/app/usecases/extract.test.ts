// 抽出のユースケースのテスト。LLM は決まった値を返すフェイク。本文はすべて架空
import { describe, expect, it } from "vitest";
import type { ModelPrice } from "../../domain/cost.ts";
import {
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM_PROMPT,
} from "../../domain/extraction-prompt.ts";
import { quoteHash } from "../../domain/quote/locate.ts";
import type { ExtractedStatement, ExtractionOutput } from "../../domain/statement.ts";
import type { LlmClient, OutputFormat, StructuredRequest, StructuredResult } from "../ports/llm.ts";
import { type ExtractionSettings, extractLikes, planExtraction } from "./extract.ts";

const PRICE: ModelPrice = {
  inputPerMTok: 0.1,
  outputPerMTok: 0.5,
  cacheReadPerMTok: 0.1,
  cacheWritePerMTok: 0.125,
  longContext: null,
};
const SETTINGS: ExtractionSettings = {
  model: "claude-haiku-5-5",
  maxOutputTokens: 1000,
  price: PRICE,
};
const USAGE = {
  inputTokens: 500,
  outputTokens: 100,
  cacheReadInputTokens: 0,
  cacheCreationInputTokens: 0,
};

const BODY = [
  "この文章は架空のインタビューです。",
  "森野：高校生のころ、川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました。",
  "森野：天気の話をします。",
  "森野：天気の話の続きです。",
  "森野：架空のバンドの灯台守に影響を受けました。",
].join("\n");

const statement = (s: Partial<ExtractedStatement>): ExtractedStatement => ({
  subject_name: "森野しずく",
  object_name: "川辺みどり",
  polarity: "likes",
  attribution: "self",
  quote: "",
  work_title: null,
  translation: null,
  ...s,
});

/** 決まった応答を返し、受け取ったリクエストを記録するフェイク */
function fakeLlm(response: Partial<StructuredResult>): LlmClient & { calls: StructuredRequest[] } {
  const calls: StructuredRequest[] = [];
  return {
    calls,
    async structured(request) {
      calls.push(request);
      return {
        model: request.model,
        output: null,
        stopReason: "end_turn",
        usage: USAGE,
        costUsd: 0.0001,
        ...response,
      };
    },
    async countTokens() {
      throw new Error("見積もりで countTokens を呼ばない");
    },
  };
}

const OUTPUT: OutputFormat<ExtractionOutput> = {
  jsonSchema: { type: "object" },
  parse: (value) =>
    typeof value === "object" && value !== null && "statements" in value
      ? { ok: true, value: value as ExtractionOutput }
      : { ok: false, error: "statements がありません" },
};

/** 2万トークンを超え、語を1つも含まない本文 */
const LONG_WITHOUT_KEYWORDS = "天気の話です。\n".repeat(3000);

const paste = (body: string) => ({ kind: "paste" as const, title: null, body });

describe("planExtraction", () => {
  it("事前フィルタ後の抜粋をユーザー入力に入れ、見積もりを出す", () => {
    const plan = planExtraction(paste(BODY), ["森野しずく"], SETTINGS, OUTPUT);
    expect(plan.prefilter.kept).toHaveLength(5);
    expect(plan.request?.system).toBe(EXTRACTION_SYSTEM_PROMPT);
    expect(plan.request?.user).toContain("取材対象: 森野しずく");
    expect(plan.request?.schema).toEqual({ type: "object" });
    expect(plan.promptVersion).toBe(EXTRACTION_PROMPT_VERSION);
    expect(plan.estimateUsd).toBeCloseTo((plan.promptTokens * 0.1 + 1000 * 0.5) / 1e6, 12);
  });
});

describe("extractLikes", () => {
  it("2万トークンを超える本文で、該当する段落がなければ、LLMのポートを呼ばずに抽出0件で終える", async () => {
    const llm = fakeLlm({});
    const result = await extractLikes(
      { llm, output: OUTPUT },
      paste(LONG_WITHOUT_KEYWORDS),
      [],
      SETTINGS,
    );
    expect(llm.calls).toEqual([]);
    expect(result).toEqual({
      ok: true,
      plan: expect.objectContaining({ request: null, estimateUsd: 0, promptTokens: 0 }),
      run: null,
      statements: [],
      located: [],
      dropped: [],
      fuzzyMatchCount: 0,
    });
  });

  it("引用の位置が見つかったものを残し、見つからないものを破棄する", async () => {
    const exact = statement({
      quote: "川辺みどりさんの“夜の温室”を読んで",
      work_title: "夜の温室",
    });
    const fuzzy = statement({
      object_name: "灯台守",
      polarity: "influenced_by",
      quote: "架空のバンドの灯台守に影響をうけました。",
    });
    const invented = statement({
      object_name: "村上春樹",
      quote: "村上春樹の小説を毎日読んでいます。",
    });
    const llm = fakeLlm({ output: { statements: [exact, fuzzy, invented] } });

    const result = await extractLikes(
      { llm, output: OUTPUT },
      paste(BODY),
      ["森野しずく"],
      SETTINGS,
    );
    if (!result.ok) throw new Error(result.message);
    expect(llm.calls).toHaveLength(1);

    const exactText = "川辺みどりさんの『夜の温室』を読んで";
    const exactStart = BODY.indexOf(exactText);
    const fuzzyText = "架空のバンドの灯台守に影響を受けました。";
    const fuzzyStart = BODY.indexOf(fuzzyText);
    expect(result.located).toEqual([
      {
        subject_name: "森野しずく",
        object_name: "川辺みどり",
        polarity: "likes",
        attribution: "self",
        work_title: "夜の温室",
        translation: null,
        evidence: {
          ok: true,
          match: "exact",
          similarity: 1,
          spanStart: exactStart,
          spanEnd: exactStart + exactText.length,
          text: exactText,
          clipped: false,
          quoteHash: quoteHash(exactText),
        },
      },
      {
        subject_name: "森野しずく",
        object_name: "灯台守",
        polarity: "influenced_by",
        attribution: "self",
        work_title: null,
        translation: null,
        evidence: {
          ok: true,
          match: "fuzzy",
          similarity: expect.closeTo(1 - 1 / 20, 10),
          spanStart: fuzzyStart,
          spanEnd: fuzzyStart + fuzzyText.length,
          text: fuzzyText,
          clipped: false,
          quoteHash: quoteHash(fuzzyText),
        },
      },
    ]);
    expect(result.dropped).toEqual([
      { statement: invented, reason: "low_similarity", similarity: expect.any(Number) },
    ]);
    expect(result.fuzzyMatchCount).toBe(1);
    expect(result.run).toEqual({
      model: "claude-haiku-5-5",
      promptVersion: EXTRACTION_PROMPT_VERSION,
      usage: USAGE,
      costUsd: 0.0001,
    });
  });

  it.each([
    ["出力が上限で切れた", { output: null, stopReason: "max_tokens" }, "truncated"],
    ["JSON として読めない", { output: null, stopReason: "refusal" }, "invalid_output"],
    ["スキーマに合わない", { output: { items: [] } }, "invalid_output"],
  ] as const)("%s場合は失敗を返し、それまでの実費を記録する", async (_, response, reason) => {
    const llm = fakeLlm(response);
    const result = await extractLikes({ llm, output: OUTPUT }, paste(BODY), [], SETTINGS);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe(reason);
    expect(result.run.costUsd).toBe(0.0001);
  });
});

describe("送る本文（ADR 0027）", () => {
  it("2万トークン以下の本文は、語を含まない段落も丸ごと送る", () => {
    const plan = planExtraction(
      paste(`${BODY}\n『夜の温室』は何度も読み返しています。`),
      [],
      SETTINGS,
      OUTPUT,
    );
    expect(plan.prefilter.mode).toBe("full");
    expect(plan.request?.user).toContain("『夜の温室』は何度も読み返しています。");
    expect(plan.request?.user).toContain("森野：天気の話をします。");
  });
});
