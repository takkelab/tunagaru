// Anthropic アダプタのテスト。cassette は手で書いた応答（synthetic）。実APIでの確認は test/live/extract.live.test.ts で行う
import { describe, expect, it } from "vitest";
import {
  SYNTHETIC_NAME,
  SYNTHETIC_OUTPUT,
  syntheticRequest,
} from "../../../tools/cassette/anthropic-synthetic.ts";
import { createReplayFetch, loadCassette } from "../../../tools/cassette/cassette.ts";
import type { FetchLike } from "../../app/ports/fetch.ts";
import { MODEL_PRICES } from "../../shared/config/models.ts";
import { AnthropicLlmClient } from "./client.ts";

const apiKey = `test-${crypto.randomUUID()}`;
const client = (fetchImpl: FetchLike) =>
  new AnthropicLlmClient({ apiKey, fetchImpl, prices: MODEL_PRICES, maxRetries: 0 });

/** 応答の本文だけを差し替えた fetch */
const respond =
  (message: Record<string, unknown>): FetchLike =>
  async () =>
    Response.json({
      id: "msg_x",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
      ...message,
    });

describe("AnthropicLlmClient", () => {
  it("構造化出力で呼び、解析した JSON・トークン数・費用を返す", async () => {
    const result = await client(createReplayFetch(loadCassette(SYNTHETIC_NAME))).structured(
      syntheticRequest(),
    );
    expect(result).toEqual({
      model: "claude-haiku-5-5",
      output: SYNTHETIC_OUTPUT,
      stopReason: "end_turn",
      usage: {
        inputTokens: 812,
        outputTokens: 143,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
      },
      // 812 × 0.1 + 143 × 0.5 = 152.7（100万トークンあたりの米ドル）
      costUsd: 0.0001527,
    });
  });

  it("出力の上限で打ち切られたら output を null にし、費用は返す", async () => {
    const result = await client(
      respond({ content: [{ type: "text", text: '{"statements": [' }], stop_reason: "max_tokens" }),
    ).structured(syntheticRequest());
    expect(result.output).toBeNull();
    expect(result.stopReason).toBe("max_tokens");
    expect(result.costUsd).toBeCloseTo((10 * 0.1 + 5 * 0.5) / 1e6, 12);
  });

  it("JSON として読めない出力は null にする", async () => {
    const result = await client(
      respond({ content: [{ type: "text", text: "not json" }], stop_reason: "end_turn" }),
    ).structured(syntheticRequest());
    expect(result.output).toBeNull();
  });

  it("単価が設定にないモデルは呼ばない", async () => {
    const neverCalled: FetchLike = () => Promise.reject(new Error("呼ばれないはず"));
    await expect(
      client(neverCalled).structured({ ...syntheticRequest(), model: "claude-unknown" }),
    ).rejects.toThrow("単価が設定にありません");
  });

  it("countTokens は入力のトークン数を返す", async () => {
    const fetchImpl: FetchLike = async (url) => {
      expect(url).toBe("https://api.anthropic.com/v1/messages/count_tokens");
      return Response.json({ input_tokens: 321 });
    };
    expect(await client(fetchImpl).countTokens(syntheticRequest())).toBe(321);
  });
});
