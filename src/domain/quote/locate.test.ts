// 照合器の表形式のテスト（docs/spec/process.md ステップ3 の完了条件1）。本文はすべて架空
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../hash/sha256.ts";
import { FUZZY_THRESHOLD, LENGTH_TOLERANCE, locateQuote, MAX_QUOTE_CHARS } from "./locate.ts";

const BODY = [
  "森野：高校生のころ、川辺みどりさんの『夜の温室』を読んだのが始まりです。",
  "  いちばん好きな小説を聞かれたら、迷わずこの本を挙げます。",
  "",
  "ＡＢＣ　２０２０—２０２１年のツアーでは、「灯台守」の曲を毎晩聴いていました。",
  "東京ー大阪の移動中は、スーパーカーのような音が好きです。",
  "最近は吉本ばななの本を読んでいます。",
].join("\n");

const LONG = `前置き。${"川辺みどりの小説はどれも好きで、".repeat(20)}終わり。`;

describe("locateQuote: 一致するもの", () => {
  it.each([
    [
      "全角英数字と全角空白",
      "ABC 2020-2021年のツアー",
      [],
      "exact",
      "ＡＢＣ　２０２０—２０２１年のツアー",
    ],
    ["半角カナ", "ｽｰﾊﾟｰｶｰのような音", [], "exact", "スーパーカーのような音"],
    [
      "空白・改行の揺れ",
      "始まりです。\n\n いちばん好きな小説",
      [],
      "exact",
      "始まりです。\n  いちばん好きな小説",
    ],
    ["引用符の揺れ", "川辺みどりさんの“夜の温室”を", [], "exact", "川辺みどりさんの『夜の温室』を"],
    ["引用符の揺れ（かぎ括弧と半角）", '"灯台守"の曲', [], "exact", "「灯台守」の曲"],
    ["ダッシュの揺れ（en dash）", "2020–2021年", [], "exact", "２０２０—２０２１年"],
    [
      "ダッシュの揺れ（漢字の後の長音記号はダッシュ）",
      "東京—大阪の移動中",
      [],
      "exact",
      "東京ー大阪の移動中",
    ],
    [
      "長音記号（カタカナの直後はそのまま）",
      "スーパーカーのような",
      [],
      "exact",
      "スーパーカーのような",
    ],
    [
      "あいまい一致: 1字の脱字",
      "川辺みどりさんの『夜の温室』を読んだのが始りです。",
      ["川辺みどり"],
      "fuzzy",
      "川辺みどりさんの『夜の温室』を読んだのが始まりです。",
    ],
    [
      "あいまい一致: 2字の誤字",
      "川辺みどりさんの『夜の温室』を読んだのが始まりでした。",
      ["川辺みどり"],
      "fuzzy",
      "川辺みどりさんの『夜の温室』を読んだのが始まりです。",
    ],
    [
      "あいまい一致: 別名が範囲に含まれる",
      "「灯台守」の曲を毎晩聞いていました。",
      ["Todaimori", "灯台守"],
      "fuzzy",
      "「灯台守」の曲を毎晩聴いていました。",
    ],
    [
      "あいまい一致: カタカナとひらがなの揺れ",
      "最近は吉本バナナの本を読んでいます。",
      ["吉本ばなな"],
      "fuzzy",
      "最近は吉本ばななの本を読んでいます。",
    ],
  ] as const)("%s", (_, quote, names, match, text) => {
    const result = locateQuote(BODY, quote, names);
    if (!result.ok) throw new Error(`一致しませんでした: ${result.reason}`);
    expect(result.match).toBe(match);
    // 保存される文字列は LLM の quote ではなく本文側の文字列で、位置が正規化前の本文と一致する
    expect(result.text).toBe(text);
    expect(BODY.slice(result.spanStart, result.spanEnd)).toBe(text);
    expect(result.clipped).toBe(false);
  });

  it("保存される値を丸ごと比べる（exact）", () => {
    const quote = "ABC 2020-2021年";
    const start = BODY.indexOf("ＡＢＣ");
    expect(locateQuote(BODY, quote, [])).toEqual({
      ok: true,
      match: "exact",
      similarity: 1,
      spanStart: start,
      spanEnd: start + "ＡＢＣ　２０２０—２０２１年".length,
      text: "ＡＢＣ　２０２０—２０２１年",
      clipped: false,
      // 本文側の文字列を正規化した「ABC 2020-2021年」のハッシュ
      quoteHash: sha256Hex("ABC 2020-2021年"),
    });
  });
});

describe("locateQuote: 破棄するもの", () => {
  it.each([
    [
      "捏造した引用",
      "村上春樹の小説を毎日読んでいて、全部好きです。",
      ["村上春樹"],
      "low_similarity",
    ],
    [
      "類似度が閾値未満（誤字が多い）",
      "川辺さんの『夜の温室』を読んだことがきっかけでした。",
      ["川辺みどり"],
      "low_similarity",
    ],
    [
      "相手の名前も別名も範囲に含まない",
      "いちばん好きな小説を聞かれたら、迷わずこの本をあげます。",
      ["川辺みどり", "Kawabe Midori"],
      "name_missing",
    ],
    [
      "長音記号をダッシュにした引用（カタカナの直後）",
      "ス-パ-カ-",
      ["スーパーカー"],
      "low_similarity",
    ],
    ["空の引用", " 　\n", ["川辺みどり"], "empty_quote"],
    ["本文より長い引用", BODY + BODY, ["川辺みどり"], "not_found"],
  ] as const)("%s", (_, quote, names, reason) => {
    const result = locateQuote(BODY, quote, names);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe(reason);
  });
});

describe("locateQuote: 200字を超える範囲", () => {
  it("照合は全文で行い、保存と表示は200字で切る", () => {
    const quote = LONG.slice(4, -4);
    expect(Array.from(quote).length).toBeGreaterThan(MAX_QUOTE_CHARS);
    const result = locateQuote(LONG, quote, []);
    if (!result.ok) throw new Error(result.reason);
    expect(result.clipped).toBe(true);
    expect(result.spanStart).toBe(4);
    expect(Array.from(result.text).length).toBe(MAX_QUOTE_CHARS);
    expect(LONG.slice(result.spanStart, result.spanEnd)).toBe(result.text);
  });
});

describe("定数", () => {
  it("閾値と範囲の幅を固定する", () => {
    expect({ FUZZY_THRESHOLD, LENGTH_TOLERANCE, MAX_QUOTE_CHARS }).toEqual({
      FUZZY_THRESHOLD: 0.85,
      LENGTH_TOLERANCE: 0.2,
      MAX_QUOTE_CHARS: 200,
    });
  });
});

describe("locateQuote: 半角カナの濁点を含む範囲", () => {
  it("範囲の末尾が半角の濁点で終わるとき、濁点まで本文側の文字列に含める", () => {
    const body = "好きなバンドはｽｰﾊﾟｰｶｰﾄﾞ";
    const result = locateQuote(body, "好きなバンドはスーパーカード", []);
    if (!result.ok) throw new Error(result.reason);
    expect(result.text).toBe("好きなバンドはｽｰﾊﾟｰｶｰﾄﾞ");
  });
});
