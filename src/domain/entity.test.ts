import { describe, expect, it } from "vitest";
import { entityKindOf } from "./entity.ts";

describe("entityKindOf", () => {
  it.each([
    ["人間", ["Q5"], "person"],
    ["ロックバンド", ["Q5741069"], "group"],
    ["P31 なし", [], "person"],
  ])("%s → %s", (_, instanceOf, expected) => {
    expect(entityKindOf({ instanceOf })).toBe(expected);
  });
});
