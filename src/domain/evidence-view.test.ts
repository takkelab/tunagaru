import { describe, expect, it } from "vitest";
import { contextAround, entityLinks, needsCaution, workLinks } from "./evidence-view.ts";

describe("needsCaution", () => {
  it.each([
    ["exact", "self", false],
    ["fuzzy", "self", true],
    ["exact", "third_party", true],
    ["fuzzy", "third_party", true],
  ] as const)("%s・%s → %s", (match, attribution, expected) => {
    expect(needsCaution({ match, attribution })).toBe(expected);
  });
});

describe("contextAround", () => {
  const body = "0123456789ABCDEFGHIJ";
  it.each([
    [10, 12, 3, { before: "789", after: "CDE" }],
    [0, 2, 3, { before: "", after: "234" }],
    [18, 20, 3, { before: "FGH", after: "" }],
    [5, 5, 2, { before: "34", after: "56" }],
    [-1, 2, 3, { before: "", after: "" }],
    [5, 3, 3, { before: "", after: "" }],
    [5, 21, 3, { before: "", after: "" }],
  ])("[%s, %s) ±%s", (start, end, chars, expected) => {
    expect(contextAround(body, start, end, chars)).toEqual(expected);
  });

  it("既定では前後100字", () => {
    const long = `${"あ".repeat(150)}引用${"い".repeat(150)}`;
    expect(contextAround(long, 150, 152)).toEqual({
      before: "あ".repeat(100),
      after: "い".repeat(100),
    });
  });
});

describe("外部リンク", () => {
  it("QID があれば Wikipedia（ja・en）と Wikidata", () => {
    expect(entityLinks("Q1")).toEqual([
      {
        label: "Wikipedia（日本語）",
        url: "https://www.wikidata.org/wiki/Special:GoToLinkedPage/jawiki/Q1",
      },
      {
        label: "Wikipedia（英語）",
        url: "https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/Q1",
      },
      { label: "Wikidata", url: "https://www.wikidata.org/wiki/Q1" },
    ]);
  });

  it("QID がなければ何も出さない", () => {
    expect(entityLinks(null)).toEqual([]);
    expect(workLinks(null)).toEqual([]);
  });

  it("作品は Wikidata だけ", () => {
    expect(workLinks("Q2")).toEqual([
      { label: "Wikidata", url: "https://www.wikidata.org/wiki/Q2" },
    ]);
  });
});
