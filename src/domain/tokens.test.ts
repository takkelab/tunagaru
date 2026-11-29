import { describe, expect, it } from "vitest";
import { estimateTokens } from "./tokens.ts";

describe("estimateTokens", () => {
  it.each([
    ["空", "", 0],
    ["日本語は1字1トークン", "好きな本", 4],
    ["ASCII は3字で1トークン（切り上げ）", "abcd", 2],
    ["混在", "Banana と吉本", 2 + 4],
    ["サロゲートペアも1字", "𠮷野", 2],
  ])("%s", (_, text, expected) => {
    expect(estimateTokens(text)).toBe(expected);
  });
});
