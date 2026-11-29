import { describe, expect, it } from "vitest";
import { fixedClock, systemClock } from "./clock.ts";

describe("clock", () => {
  it("fixedClock は常に同じ時刻を返し、返した Date を書き換えても影響しない", () => {
    const clock = fixedClock("2026-11-29T09:00:00+09:00");
    const first = clock.now();
    first.setFullYear(2000);
    expect(clock.now().toISOString()).toBe("2026-11-29T00:00:00.000Z");
  });

  it("fixedClock は読めない時刻を拒否する", () => {
    expect(() => fixedClock("not a date")).toThrow("時刻として読めません");
  });

  it("systemClock は現在時刻を返す", () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});
