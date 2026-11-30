import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, paginate, parseCursor, parseLimit } from "./page.ts";

describe("parseCursor", () => {
  it.each([
    [undefined, 0],
    ["", 0],
    ["0", 0],
    ["20", 20],
    ["-1", null],
    ["01", null],
    ["abc", null],
    ["1.5", null],
    ["9999999999", null],
  ])("%s → %s", (input, expected) => {
    expect(parseCursor(input)).toBe(expected);
  });
});

describe("parseLimit", () => {
  it.each([
    [undefined, DEFAULT_PAGE_LIMIT],
    ["", DEFAULT_PAGE_LIMIT],
    ["1", 1],
    [String(MAX_PAGE_LIMIT), MAX_PAGE_LIMIT],
    [String(MAX_PAGE_LIMIT + 1), null],
    ["0", null],
    ["x", null],
  ])("%s → %s", (input, expected) => {
    expect(parseLimit(input)).toBe(expected);
  });

  it("上限が既定値より小さければ、省略時は上限にする", () => {
    expect(parseLimit(undefined, 5)).toBe(5);
  });
});

describe("paginate", () => {
  const items = ["a", "b", "c", "d", "e"];
  it.each([
    [0, 2, { items: ["a", "b"], nextCursor: "2" }],
    [2, 2, { items: ["c", "d"], nextCursor: "4" }],
    [4, 2, { items: ["e"], nextCursor: null }],
    [0, 5, { items, nextCursor: null }],
    [9, 2, { items: [], nextCursor: null }],
  ])("offset %s・limit %s", (offset, limit, expected) => {
    expect(paginate(items, offset, limit)).toEqual(expected);
  });
});
