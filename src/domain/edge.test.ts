import { describe, expect, it } from "vitest";
import { type EdgeStatus, statusAfterNewEvidence } from "./edge.ts";

describe("statusAfterNewEvidence（却下の維持）", () => {
  it.each<[string, EdgeStatus, boolean, EdgeStatus]>([
    ["却下済み・同じ引用 → 却下のまま", "rejected", true, "rejected"],
    ["却下済み・新しい引用 → 再確認に戻す", "rejected", false, "unverified"],
    ["確認済みは変えない", "approved", false, "approved"],
    ["未確認は変えない", "unverified", false, "unverified"],
    ["名寄せ待ちは変えない", "pending_resolution", false, "pending_resolution"],
  ])("%s", (_, current, rejected, expected) => {
    expect(statusAfterNewEvidence(current, rejected)).toBe(expected);
  });
});
