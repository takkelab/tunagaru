import { describe, expect, it } from "vitest";
import { isShownPolarity, POLARITIES, type Polarity } from "./statement.ts";

describe("isShownPolarity", () => {
  it.each<[Polarity, boolean, boolean]>([
    ["likes", true, true],
    ["influenced_by", true, true],
    ["past_like", false, true],
    ["dislikes", false, false],
    ["denies_influence", false, false],
  ])("%s: 既定 %s、昔の好きも出す設定 %s", (polarity, byDefault, withPastLike) => {
    expect(isShownPolarity(polarity, { includePastLike: false })).toBe(byDefault);
    expect(isShownPolarity(polarity, { includePastLike: true })).toBe(withPastLike);
  });

  it("極性の一覧を固定する", () => {
    expect(POLARITIES).toEqual([
      "likes",
      "influenced_by",
      "past_like",
      "dislikes",
      "denies_influence",
    ]);
  });
});
