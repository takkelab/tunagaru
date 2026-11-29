// API と LLM 出力の Zod スキーマ。ここに登録したものは schema/<名前>.json に生成される（pnpm gen:schema）
import type { z } from "zod";
import { extractionOutputSchema } from "./extraction.ts";

export {
  extractionOutputJsonSchema,
  extractionOutputSchema,
  type ParseResult,
  parseExtractionOutput,
} from "./extraction.ts";

export const LAYER = "shared/contract";

/** 名前（kebab-case）→ スキーマ */
export const schemas: Record<string, z.ZodType> = {
  "extraction-output": extractionOutputSchema,
};
