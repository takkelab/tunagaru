import { describe, expect, it } from "vitest";
import { CREATOR_ROLES } from "./creator-role.ts";

describe("CREATOR_ROLES", () => {
  it("work_creator.role の値を固定する（docs/spec/data.md#テーブル）", () => {
    expect(CREATOR_ROLES).toEqual(["author", "lyricist", "composer", "performer", "director"]);
  });
});
