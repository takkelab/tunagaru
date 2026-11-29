// 引用照合（docs/spec/data.md#引用照合、ADR 0024）。
// LLMの quote を「本文中の位置を探す手がかり」として使い、本文側の範囲と文字列を返す。
import { sha256Hex } from "../hash/sha256.ts";
import { approxSearch } from "./approx.ts";
import { type Normalized, normalize, unitEnd } from "./normalize.ts";

/** あいまい一致で通す類似度の下限（1 − 編集距離 ÷ quote の長さ） */
export const FUZZY_THRESHOLD = 0.85;
/** あいまい一致で探す本文の範囲の長さ（quote の長さの±20%） */
export const LENGTH_TOLERANCE = 0.2;
/** 保存と表示に使う本文側の文字列の上限（字数。コードポイントで数える） */
export const MAX_QUOTE_CHARS = 200;

export type QuoteMatch = "exact" | "fuzzy";

export type LocatedQuote = {
  ok: true;
  match: QuoteMatch;
  similarity: number;
  /** 正規化前の本文上の範囲 [spanStart, spanEnd)。200字で切った場合は、切ったあとの範囲 */
  spanStart: number;
  spanEnd: number;
  /** 本文側の文字列（= body.slice(spanStart, spanEnd)）。LLMの quote ではない */
  text: string;
  /** 見つかった範囲が200字を超え、切ったかどうか */
  clipped: boolean;
  /** text を正規化したものの SHA-256 */
  quoteHash: string;
};

export type QuoteDropReason =
  /** quote が空（正規化後に何も残らない） */
  | "empty_quote"
  /** 長さの近い範囲が本文にない（本文が短すぎる） */
  | "not_found"
  /** 類似度が閾値未満 */
  | "low_similarity"
  /** あいまい一致の範囲に、相手の名前も別名も含まれていない */
  | "name_missing";

export type DroppedQuote = { ok: false; reason: QuoteDropReason; similarity: number };

export type LocateResult = LocatedQuote | DroppedQuote;

/**
 * quote の位置を body の中で探す。names は相手の名前と別名（あいまい一致のときだけ、範囲に含まれていることを求める）。
 */
export function locateQuote(body: string, quote: string, names: readonly string[]): LocateResult {
  const exactBody = normalize(body);
  const exactQuote = normalize(quote);
  if (exactQuote.text === "") return { ok: false, reason: "empty_quote", similarity: 0 };

  const index = exactBody.text.indexOf(exactQuote.text);
  if (index >= 0) {
    return located(body, exactBody, index, index + exactQuote.text.length, "exact", 1);
  }

  const fuzzyBody = normalize(body, { fuzzy: true });
  const fuzzyQuote = normalize(quote, { fuzzy: true }).text;
  const hit = approxSearch(fuzzyBody.text, fuzzyQuote, LENGTH_TOLERANCE);
  if (hit === null) return { ok: false, reason: "not_found", similarity: 0 };

  const similarity = 1 - hit.distance / fuzzyQuote.length;
  if (similarity < FUZZY_THRESHOLD) return { ok: false, reason: "low_similarity", similarity };

  const window = fuzzyBody.text.slice(hit.start, hit.end);
  const hasName = names
    .map((n) => normalize(n, { fuzzy: true }).text)
    .some((n) => n !== "" && window.includes(n));
  if (!hasName) return { ok: false, reason: "name_missing", similarity };

  return located(body, fuzzyBody, hit.start, hit.end, "fuzzy", similarity);
}

/** 保存する本文側の文字列から quote_hash を作る */
export function quoteHash(text: string): string {
  return sha256Hex(normalize(text).text);
}

function located(
  body: string,
  normalized: Normalized,
  start: number,
  end: number,
  match: QuoteMatch,
  similarity: number,
): LocatedQuote {
  const spanStart = normalized.map[start] as number;
  const fullEnd = unitEnd(body, normalized.map[end - 1] as number);
  const chars = Array.from(body.slice(spanStart, fullEnd));
  const clipped = chars.length > MAX_QUOTE_CHARS;
  const text = clipped ? chars.slice(0, MAX_QUOTE_CHARS).join("") : chars.join("");
  return {
    ok: true,
    match,
    similarity,
    spanStart,
    spanEnd: spanStart + text.length,
    text,
    clipped,
    quoteHash: quoteHash(text),
  };
}
