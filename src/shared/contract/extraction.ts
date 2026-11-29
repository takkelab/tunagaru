// 抽出の構造化出力のスキーマ（docs/spec/data.md#引用照合）。LLMに渡す JSON Schema も、これから作る
import { z } from "zod";
import type { ExtractionOutput } from "../../domain/statement.ts";
import { ATTRIBUTIONS, POLARITIES } from "../../domain/statement.ts";

export const extractedStatementSchema = z.object({
  subject_name: z.string().describe("語っている人の名前"),
  object_name: z.string().describe("好きだと語られた作り手の名前"),
  polarity: z.enum(POLARITIES),
  attribution: z.enum(ATTRIBUTIONS),
  quote: z.string().describe("本文からそのまま写した部分（200字以内）"),
  work_title: z.string().nullable().describe("作品の題名。なければ null"),
  translation: z.string().nullable().describe("quote が日本語以外なら日本語訳。日本語なら null"),
});

export const extractionOutputSchema = z.object({
  statements: z.array(extractedStatementSchema),
}) satisfies z.ZodType<ExtractionOutput>;

/** LLMに渡す JSON Schema（schema/extraction-output.json から、API が受け付けない $schema を除いたもの） */
export function extractionOutputJsonSchema(): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(extractionOutputSchema, {
    target: "draft-2020-12",
  });
  return schema;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseExtractionOutput(value: unknown): ParseResult<ExtractionOutput> {
  const result = extractionOutputSchema.safeParse(value);
  if (result.success) return { ok: true, value: result.data };
  const issues = result.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
  return { ok: false, error: issues.join("; ") };
}
