import { describe, expect, it } from "vitest";
import { isSpeakerOf } from "./speaker.ts";

const MORINO = ["森野しずく", "Shizuku Morino", "もりのしずく"];

describe("isSpeakerOf", () => {
  it.each([
    ["表示名と同じ", "森野しずく", true],
    ["空白と中黒の違い", "森野・しずく", true],
    ["名字だけ", "森野", true],
    ["敬称つき", "森野さん", true],
    ["英語の名前（大文字小文字の違い）", "shizuku morino", true],
    ["英語の名字だけ", "Morino", true],
    ["別名（ひらがな）", "もりのしずく", true],
    ["対談の相手", "灰谷ルカ", false],
    ["インタビュアー", "インタビュアー", false],
    ["聞き手（編集部）", "編集部", false],
    ["1字だけでは一致させない", "森", false],
    ["空", "", false],
    ["空白だけ", "  ", false],
  ])("%s: %s → %s", (_, name, expected) => {
    expect(isSpeakerOf(name, MORINO)).toBe(expected);
  });

  it("起点の名前が空なら、どの発言者にも一致しない", () => {
    expect(isSpeakerOf("森野", [""])).toBe(false);
  });
});
