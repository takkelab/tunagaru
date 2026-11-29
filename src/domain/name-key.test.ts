import { describe, expect, it } from "vitest";
import { nameKey, stripTitleBrackets, titleKey } from "./name-key.ts";

describe("nameKey", () => {
  it.each([
    ["空白の有無", "村上 春樹", "村上春樹"],
    ["全角空白", "村上　春樹", "村上春樹"],
    ["英字の大小と空白", "Haruki Murakami", "harukimurakami"],
    ["全角英字", "ＭＩＣＯ", "mico"],
    ["中黒", "J・K・ローリング", "jkローリング"],
    ["イニシャルのピリオド", "J. R. R. Tolkien", "jrrtolkien"],
    ["半角カナ", "ﾊﾞﾅﾅ", "バナナ"],
  ])("%s: %s → %s", (_, input, expected) => {
    expect(nameKey(input)).toBe(expected);
  });

  it("ひらがなとカタカナは区別する（別名として登録して吸収する）", () => {
    expect(nameKey("よしもとばなな")).not.toBe(nameKey("ヨシモトバナナ"));
  });
});

describe("titleKey", () => {
  it.each([
    ["二重かぎ括弧", "『ノルウェイの森』", "ノルウェイの森"],
    ["かぎ括弧", "「キッチン」", "キッチン"],
    ["引用符", "“Kid A”", "kida"],
    ["括弧なし", "TUGUMI", "tugumi"],
  ])("%s: %s → %s", (_, input, expected) => {
    expect(titleKey(input)).toBe(expected);
  });
});

describe("stripTitleBrackets", () => {
  it.each([
    ["『ノルウェイの森』", "ノルウェイの森"],
    [" 「キッチン」 ", "キッチン"],
    ["TUGUMI", "TUGUMI"],
  ])("%s → %s", (input, expected) => {
    expect(stripTitleBrackets(input)).toBe(expected);
  });
});
