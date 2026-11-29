// LLM のポート。構造化出力で1回呼ぶ。出力の検証（Zod）は呼び出し側で行う
import type { TokenUsage } from "../../domain/cost.ts";

export type StructuredRequest = {
  model: string;
  system: string;
  user: string;
  /** 出力の JSON Schema */
  schema: Record<string, unknown>;
  maxTokens: number;
};

export type StructuredResult = {
  model: string;
  /** 解析した JSON。打ち切りなどで解析できなければ null */
  output: unknown;
  stopReason: string | null;
  usage: TokenUsage;
  costUsd: number;
};

export interface LlmClient {
  structured(request: StructuredRequest): Promise<StructuredResult>;
  /** 入力のトークン数（見積もり用。課金されない） */
  countTokens(request: Pick<StructuredRequest, "model" | "system" | "user">): Promise<number>;
}
