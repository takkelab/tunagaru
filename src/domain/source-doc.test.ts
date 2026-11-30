import { describe, expect, it } from "vitest";
import { guessLang, isFreshFetch, runOutputPathOf, textPathOf } from "./source-doc.ts";

const DAY = 24 * 60 * 60 * 1000;

describe("本文のキャッシュ", () => {
  it("本文と抽出の出力のパスは data/ の下", () => {
    expect(textPathOf("abc")).toBe("data/texts/abc.txt");
    expect(runOutputPathOf("run_1")).toBe("data/runs/run_1.json");
  });

  it.each([
    ["29日前なら取り直さない", 29 * DAY, true],
    ["30日ちょうどなら取り直す", 30 * DAY, false],
    ["31日前なら取り直す", 31 * DAY, false],
  ])("%s", (_, age, fresh) => {
    expect(isFreshFetch(0, age)).toBe(fresh);
  });
});

describe("guessLang", () => {
  it.each([
    ["かなを含む", "村上春樹が好きです", "ja"],
    ["漢字だけでは決めず、英語とみなす", "Love and peace", "en"],
  ])("%s", (_, text, lang) => {
    expect(guessLang(text)).toBe(lang);
  });
});
