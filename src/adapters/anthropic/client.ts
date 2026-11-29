// LlmClient ポートの実装。構造化出力（output_config.format）で1回呼び、トークン数から費用を出す薄いラッパー
import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type { FetchLike } from "../../app/ports/fetch.ts";
import type { LlmClient, StructuredRequest, StructuredResult } from "../../app/ports/llm.ts";
import { costUsd, type ModelPrice, type TokenUsage } from "../../domain/cost.ts";

export type AnthropicLlmOptions = {
  apiKey: string;
  fetchImpl: FetchLike;
  /** モデルIDごとの単価。載っていないモデルは呼ばない（費用を記録できないため） */
  prices: Record<string, ModelPrice>;
  maxRetries?: number;
};

export class AnthropicLlmClient implements LlmClient {
  readonly #client: Anthropic;
  readonly #prices: Record<string, ModelPrice>;

  constructor(options: AnthropicLlmOptions) {
    const fetchImpl = options.fetchImpl;
    this.#client = new Anthropic({
      apiKey: options.apiKey,
      fetch: (input, init) => fetchImpl(input instanceof Request ? input.url : String(input), init),
      maxRetries: options.maxRetries ?? 2,
    });
    this.#prices = options.prices;
  }

  async structured(request: StructuredRequest): Promise<StructuredResult> {
    const price = this.#price(request.model);
    const res = await this.#client.messages.create({
      model: request.model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: [{ role: "user", content: request.user }],
      // SDK の zodOutputFormat と同じ変換をかける（API が受け付けない書き方を直す）
      output_config: {
        format: { type: "json_schema", schema: transformJSONSchema(request.schema) },
      },
    });
    const usage: TokenUsage = {
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      cacheReadInputTokens: res.usage.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: res.usage.cache_creation_input_tokens ?? 0,
    };
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return {
      model: res.model,
      output: res.stop_reason === "end_turn" ? parseJson(text) : null,
      stopReason: res.stop_reason,
      usage,
      costUsd: costUsd(usage, price),
    };
  }

  async countTokens(
    request: Pick<StructuredRequest, "model" | "system" | "user">,
  ): Promise<number> {
    const res = await this.#client.messages.countTokens({
      model: request.model,
      system: request.system,
      messages: [{ role: "user", content: request.user }],
    });
    return res.input_tokens;
  }

  #price(model: string): ModelPrice {
    const price = this.#prices[model];
    if (!price) {
      throw new Error(
        `モデル ${model} の単価が設定にありません。src/shared/config の単価表に足してください。`,
      );
    }
    return price;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
