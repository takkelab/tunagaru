// 事前フィルタ（docs/spec/data.md#事前フィルタ、ADR 0027）。
// 2万トークン以下の本文は丸ごと送る。それを超える本文にだけ、語を含む段落と、その前後1段落を抜き出す。
// 文字起こし（前後60秒）はステップ12で足す。
import { estimateTokens } from "./tokens.ts";

/** この見積もりトークン数以下の本文は、事前フィルタをかけずに丸ごと送る */
export const FULL_TEXT_MAX_TOKENS = 20_000;

export const PREFILTER_KEYWORDS_JA = [
  "影響",
  "好き",
  "愛読",
  "憧れ",
  "ファン",
  "敬愛",
  "尊敬",
  "心酔",
  "傾倒",
  "夢中",
  "聴いて",
  "読んで",
  "観て",
  "ベスト",
  "愛聴",
  "選曲",
  "プレイリスト",
] as const;

export const PREFILTER_KEYWORDS_EN = [
  "influence",
  "influenced",
  "favorite",
  "favourite",
  "fan of",
  "admire",
  "inspired",
  "idol",
  "hero",
  "love",
  "loved",
] as const;

/** 語を含む段落の前後に、いくつの段落を足すか */
export const PREFILTER_CONTEXT_PARAGRAPHS = 1;

/** 本文中の段落の範囲 [start, end) */
export type Paragraph = { start: number; end: number };

export type PrefilterResult = {
  /** full: 丸ごと送る。filtered: 事前フィルタをかけた */
  mode: "full" | "filtered";
  /** 本文の全段落 */
  paragraphs: Paragraph[];
  /** 残した段落（本文の順） */
  kept: Paragraph[];
  /** LLMに送る本文。filtered では、間を飛ばしたところに「…」の行を入れる */
  excerpt: string;
};

const KEYWORDS: readonly string[] = [...PREFILTER_KEYWORDS_JA, ...PREFILTER_KEYWORDS_EN];

/** 語を含むか。全角の英字や大文字の揺れを吸収するため、NFKC と小文字にそろえて比べる */
export function hasKeyword(text: string): boolean {
  const t = text.normalize("NFKC").toLowerCase();
  return KEYWORDS.some((k) => t.includes(k));
}

/** 本文を段落に分ける。改行（1つ以上）で区切り、空白だけの行は段落にしない */
export function splitParagraphs(body: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const re = /[^\r\n]+/g;
  for (let m = re.exec(body); m !== null; m = re.exec(body)) {
    if (m[0].trim() !== "") paragraphs.push({ start: m.index, end: m.index + m[0].length });
  }
  return paragraphs;
}

/** LLMに送る本文を選ぶ。短い本文は丸ごと、長い本文は事前フィルタをかける */
export function selectTextToSend(body: string): PrefilterResult {
  if (estimateTokens(body) > FULL_TEXT_MAX_TOKENS) return prefilter(body);
  const paragraphs = splitParagraphs(body);
  return { mode: "full", paragraphs, kept: paragraphs, excerpt: body.trim() };
}

/** 語を含む段落と、その前後1段落を抜き出す */
export function prefilter(body: string): PrefilterResult {
  const paragraphs = splitParagraphs(body);
  const keep = new Set<number>();
  paragraphs.forEach((p, i) => {
    if (!hasKeyword(body.slice(p.start, p.end))) return;
    for (let d = -PREFILTER_CONTEXT_PARAGRAPHS; d <= PREFILTER_CONTEXT_PARAGRAPHS; d++)
      keep.add(i + d);
  });
  const keptIndexes = paragraphs.map((_, i) => i).filter((i) => keep.has(i));
  const parts: string[] = [];
  keptIndexes.forEach((index, k) => {
    const prev = keptIndexes[k - 1];
    if (prev !== undefined && prev !== index - 1) parts.push("…");
    const p = paragraphs[index] as Paragraph;
    parts.push(body.slice(p.start, p.end));
  });
  return {
    mode: "filtered",
    paragraphs,
    kept: keptIndexes.map((i) => paragraphs[i] as Paragraph),
    excerpt: parts.join("\n\n"),
  };
}
