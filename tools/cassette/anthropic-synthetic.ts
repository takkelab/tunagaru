// Anthropic アダプタのテスト用の、手で書いた（synthetic）リクエストと応答。実APIは呼ばない。
// cassette（test/fixtures/cassettes/anthropic/structured.json）は make-anthropic-synthetic.ts で作る。
// 実APIでの確認は test/live/extract.live.test.ts（pnpm test:live）で行う。
import type { StructuredRequest } from "../../src/app/ports/llm.ts";
import { readFixture } from "./cassette.ts";

export const SYNTHETIC_NAME = "anthropic/structured";
export const SYNTHETIC_INPUT = "texts/synthetic-interview.txt";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["statements"],
  properties: {
    statements: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["subject_name", "object_name", "polarity", "quote"],
        properties: {
          subject_name: { type: "string" },
          object_name: { type: "string" },
          polarity: { type: "string", enum: ["likes", "influenced_by"] },
          quote: { type: "string" },
        },
      },
    },
  },
};

export function syntheticRequest(): StructuredRequest {
  return {
    model: "claude-haiku-5-5",
    system: "本文から、人が好きな作り手を語った発言を抜き出してください。",
    user: `<document>${readFixture(SYNTHETIC_INPUT)}</document>`,
    schema: SCHEMA,
    maxTokens: 2000,
  };
}

export const SYNTHETIC_OUTPUT = {
  statements: [
    {
      subject_name: "森野しずく",
      object_name: "川辺みどり",
      polarity: "likes",
      quote: "いちばん好きな小説を聞かれたら、迷わずこの本を挙げます。",
    },
    {
      subject_name: "森野しずく",
      object_name: "灯台守",
      polarity: "influenced_by",
      quote: "彼らの歌詞に強く影響を受けました。",
    },
  ],
};

export const SYNTHETIC_USAGE = { input_tokens: 812, output_tokens: 143 };

export function syntheticResponseBody(): string {
  return JSON.stringify({
    id: "msg_synthetic_01",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text: JSON.stringify(SYNTHETIC_OUTPUT) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { ...SYNTHETIC_USAGE, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  });
}
