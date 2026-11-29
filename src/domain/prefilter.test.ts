// 事前フィルタのテスト。本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  FULL_TEXT_MAX_TOKENS,
  hasKeyword,
  PREFILTER_KEYWORDS_EN,
  PREFILTER_KEYWORDS_JA,
  prefilter,
  selectTextToSend,
  splitParagraphs,
} from "./prefilter.ts";
import { estimateTokens } from "./tokens.ts";

describe("hasKeyword", () => {
  it.each([
    ["日本語の語", "昔から川辺みどりに憧れていました。", true],
    ["英語の語（大文字）", "I was INFLUENCED by her.", true],
    ["全角の英字", "ｆａｖｏｒｉｔｅ ｂａｎｄ", true],
    ["語を含まない", "今日は晴れています。", false],
  ])("%s", (_, text, expected) => {
    expect(hasKeyword(text)).toBe(expected);
  });

  it("語の一覧を固定する（docs/spec/data.md#事前フィルタ）", () => {
    expect({ ja: PREFILTER_KEYWORDS_JA, en: PREFILTER_KEYWORDS_EN }).toEqual({
      ja: [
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
      ],
      en: [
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
      ],
    });
  });
});

describe("splitParagraphs", () => {
  it("改行で区切り、空行と空白だけの行を除く", () => {
    const body = "一\r\n\r\n二\n   \n三";
    expect(splitParagraphs(body)).toEqual([
      { start: 0, end: 1 },
      { start: 5, end: 6 },
      { start: 11, end: 12 },
    ]);
  });
});

describe("prefilter", () => {
  const body = ["A段落", "B段落", "C 好きな本の話", "D段落", "E段落", "F段落", "G 影響"].join("\n");

  it("語を含む段落と前後1段落を残し、飛ばしたところに「…」を入れる", () => {
    const result = prefilter(body);
    expect(result.excerpt).toBe(
      ["B段落", "C 好きな本の話", "D段落", "…", "F段落", "G 影響"].join("\n\n"),
    );
    expect(result.kept.map((p) => body.slice(p.start, p.end))).toEqual([
      "B段落",
      "C 好きな本の話",
      "D段落",
      "F段落",
      "G 影響",
    ]);
    expect(result.paragraphs).toHaveLength(7);
  });

  it("該当する段落がなければ、抜粋は空", () => {
    expect(prefilter("今日は晴れ。\n明日は雨。")).toEqual({
      mode: "filtered",
      paragraphs: [
        { start: 0, end: 6 },
        { start: 7, end: 12 },
      ],
      kept: [],
      excerpt: "",
    });
  });
});

describe("selectTextToSend（ADR 0027）", () => {
  it("しきい値を固定する", () => {
    expect(FULL_TEXT_MAX_TOKENS).toBe(20_000);
  });

  it("2万トークン以下の本文は、語を含まなくても丸ごと送る", () => {
    const body = "おすすめの一冊目は『夜の温室』です。\n\n何度も読み返しています。\n";
    expect(selectTextToSend(body)).toEqual({
      mode: "full",
      paragraphs: [
        { start: 0, end: 18 },
        { start: 20, end: 32 },
      ],
      kept: [
        { start: 0, end: 18 },
        { start: 20, end: 32 },
      ],
      excerpt: "おすすめの一冊目は『夜の温室』です。\n\n何度も読み返しています。",
    });
  });

  it("しきい値ちょうどは丸ごと、超えたら事前フィルタをかける", () => {
    const filler = "天".repeat(FULL_TEXT_MAX_TOKENS - 10);
    const atLimit = `${filler}\n好きな本の話です。`;
    expect(estimateTokens(atLimit)).toBe(FULL_TEXT_MAX_TOKENS);
    expect(selectTextToSend(atLimit).mode).toBe("full");
    const over = `${filler}\n好きな本の話です。続き`;
    expect(estimateTokens(over)).toBeGreaterThan(FULL_TEXT_MAX_TOKENS);
    const result = selectTextToSend(over);
    expect(result.mode).toBe("filtered");
    expect(result.excerpt).toBe(`${filler}\n\n好きな本の話です。続き`);
  });

  it("長い本文で該当する段落がなければ、送る本文は空", () => {
    const body = "天気の話。\n".repeat(FULL_TEXT_MAX_TOKENS / 4);
    const result = selectTextToSend(body);
    expect(result.mode).toBe("filtered");
    expect(result.kept).toEqual([]);
    expect(result.excerpt).toBe("");
  });
});
