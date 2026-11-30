// 抽出のユースケース（docs/spec/data.md#事前フィルタ、#引用照合）。
// 送る本文の選択（短ければ丸ごと、長ければ事前フィルタ。ADR 0027）→ LLM（構造化出力）→ 引用照合の順に行う。DBへの保存とキャッシュは investigate.ts で行う。
import { estimateUsd, type ModelPrice, type TokenUsage } from "../../domain/cost.ts";
import {
  buildExtractionUserMessage,
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM_PROMPT,
  type ExtractionSourceKind,
} from "../../domain/extraction-prompt.ts";
import { type PrefilterResult, selectTextToSend } from "../../domain/prefilter.ts";
import { type LocatedQuote, locateQuote, type QuoteDropReason } from "../../domain/quote/locate.ts";
import type { ExtractedStatement, ExtractionOutput } from "../../domain/statement.ts";
import { estimateTokens } from "../../domain/tokens.ts";
import type { LlmClient, OutputFormat, StructuredRequest } from "../ports/llm.ts";

/** 丸ごと送る本文の上限（CLI の表示用に再 export する） */
export { FULL_TEXT_MAX_TOKENS } from "../../domain/prefilter.ts";

export type ExtractionSource = {
  kind: ExtractionSourceKind;
  title: string | null;
  /** 正規化前の本文。照合と保存の位置は、この文字列の上で数える */
  body: string;
};

export type ExtractionSettings = {
  model: string;
  maxOutputTokens: number;
  price: ModelPrice;
};

export type ExtractionPlan = {
  model: string;
  promptVersion: string;
  prefilter: PrefilterResult;
  /** 本文の見積もりトークン数（事前フィルタの前と後） */
  bodyTokens: { before: number; after: number };
  /** 送るトークン数の見積もり（システムプロンプトを含む）。送らない場合は0 */
  promptTokens: number;
  maxOutputTokens: number;
  estimateUsd: number;
  /** 該当する段落がなければ null（LLMを呼ばない） */
  request: StructuredRequest | null;
};

export type LocatedStatement = Omit<ExtractedStatement, "quote"> & { evidence: LocatedQuote };

export type DroppedStatement = {
  statement: ExtractedStatement;
  reason: QuoteDropReason;
  similarity: number;
};

export type ExtractionRun = {
  model: string;
  promptVersion: string;
  usage: TokenUsage;
  costUsd: number;
};

export type LocatedStatements = {
  located: LocatedStatement[];
  dropped: DroppedStatement[];
  fuzzyMatchCount: number;
};

export type ExtractionResult =
  | ({
      ok: true;
      plan: ExtractionPlan;
      /** LLMを呼んだ場合の記録。該当する段落がなく呼ばなかった場合は null */
      run: ExtractionRun | null;
      /** 照合前の出力（キャッシュに保存して、再利用のときにもう一度照合する） */
      statements: ExtractedStatement[];
    } & LocatedStatements)
  | {
      ok: false;
      plan: ExtractionPlan;
      run: ExtractionRun;
      /** truncated: 出力が上限で切れた。invalid_output: スキーマに合わない */
      reason: "truncated" | "invalid_output";
      message: string;
    };

export type ExtractionDeps = {
  llm: LlmClient;
  output: OutputFormat<ExtractionOutput>;
};

/** LLMを呼ばずに、事前フィルタと見積もりだけを行う（--dry-run） */
export function planExtraction(
  source: ExtractionSource,
  subjectNames: readonly string[],
  settings: ExtractionSettings,
  output: Pick<OutputFormat<ExtractionOutput>, "jsonSchema">,
): ExtractionPlan {
  const filtered = selectTextToSend(source.body);
  const bodyTokens = {
    before: estimateTokens(source.body),
    after: estimateTokens(filtered.excerpt),
  };
  const base = {
    model: settings.model,
    promptVersion: EXTRACTION_PROMPT_VERSION,
    prefilter: filtered,
    bodyTokens,
    maxOutputTokens: settings.maxOutputTokens,
  };
  if (filtered.kept.length === 0) {
    return { ...base, promptTokens: 0, estimateUsd: 0, request: null };
  }
  const user = buildExtractionUserMessage({
    kind: source.kind,
    title: source.title,
    subjectNames,
    excerpt: filtered.excerpt,
  });
  const tokens = estimateTokens(EXTRACTION_SYSTEM_PROMPT) + estimateTokens(user);
  return {
    ...base,
    promptTokens: tokens,
    estimateUsd: estimateUsd(tokens, settings.maxOutputTokens, settings.price),
    request: {
      model: settings.model,
      system: EXTRACTION_SYSTEM_PROMPT,
      user,
      schema: output.jsonSchema,
      maxTokens: settings.maxOutputTokens,
    },
  };
}

export async function extractLikes(
  deps: ExtractionDeps,
  source: ExtractionSource,
  subjectNames: readonly string[],
  settings: ExtractionSettings,
): Promise<ExtractionResult> {
  const plan = planExtraction(source, subjectNames, settings, deps.output);
  if (plan.request === null) {
    return { ok: true, plan, run: null, statements: [], ...locateStatements(source.body, []) };
  }

  const res = await deps.llm.structured(plan.request);
  const run: ExtractionRun = {
    model: res.model,
    promptVersion: plan.promptVersion,
    usage: res.usage,
    costUsd: res.costUsd,
  };
  if (res.output === null) {
    return {
      ok: false,
      plan,
      run,
      reason: res.stopReason === "max_tokens" ? "truncated" : "invalid_output",
      message: `出力を JSON として読めませんでした（stop_reason=${res.stopReason ?? "null"}）`,
    };
  }
  const parsed = deps.output.parse(res.output);
  if (!parsed.ok) {
    return { ok: false, plan, run, reason: "invalid_output", message: parsed.error };
  }

  return {
    ok: true,
    plan,
    run,
    statements: parsed.value.statements,
    ...locateStatements(source.body, parsed.value.statements),
  };
}

/** LLMの出力の引用を、本文の中で探す。見つからないものは捨てる */
export function locateStatements(
  body: string,
  statements: readonly ExtractedStatement[],
): LocatedStatements {
  const located: LocatedStatement[] = [];
  const dropped: DroppedStatement[] = [];
  for (const statement of statements) {
    // 別名は名寄せのあとで足す。いまは LLM が返した名前だけで確かめる
    const result = locateQuote(body, statement.quote, [statement.object_name]);
    if (result.ok) {
      const { quote: _, ...rest } = statement;
      located.push({ ...rest, evidence: result });
    } else {
      dropped.push({ statement, reason: result.reason, similarity: result.similarity });
    }
  }
  return {
    located,
    dropped,
    fuzzyMatchCount: located.filter((s) => s.evidence.match === "fuzzy").length,
  };
}
