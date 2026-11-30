import { describe, expect, it } from "vitest";
import { canStartJob, remainingYen, tokyoMonthOf } from "./budget.ts";

const SETTINGS = { monthlyLimitYen: 500, yenPerUsd: 150 };

// domain では Date を使えない（R8）ので、時刻はエポックミリ秒で書く。右のコメントが UTC の時刻
const T = {
  nov15: 1794711600000, // 2026-11-15T03:00:00.000Z
  novStart: 1793458800000, // 2026-10-31T15:00:00.000Z（東京で 2026-11-01 00:00）
  decStart: 1796050800000, // 2026-11-30T15:00:00.000Z（東京で 2026-12-01 00:00）
  novLast: 1796050799999, // 2026-11-30T14:59:59.999Z（東京で 2026-11-30 23:59:59.999）
  janStart: 1798729200000, // 2026-12-31T15:00:00.000Z（東京で 2027-01-01 00:00）
  febStart2027: 1801407600000, // 2027-01-31T15:00:00.000Z
  feb10_2027: 1802217600000, // 2027-02-10T00:00:00.000Z
  marStart2027: 1803826800000, // 2027-02-28T15:00:00.000Z
  febStart2028: 1832943600000, // 2028-01-31T15:00:00.000Z
  feb10_2028: 1833753600000, // 2028-02-10T00:00:00.000Z
  marStart2028: 1835449200000, // 2028-02-29T15:00:00.000Z
};

describe("tokyoMonthOf", () => {
  it.each([
    ["月の途中", T.nov15, "2026-11", T.novStart, T.decStart],
    ["UTC ではまだ前月だが、東京では翌月の1日", T.decStart, "2026-12", T.decStart, T.janStart],
    ["東京で月末の 23:59", T.novLast, "2026-11", T.novStart, T.decStart],
    ["年をまたぐ", T.janStart, "2027-01", T.janStart, T.febStart2027],
    ["うるう年の2月", T.feb10_2028, "2028-02", T.febStart2028, T.marStart2028],
    ["うるう年でない2月", T.feb10_2027, "2027-02", T.febStart2027, T.marStart2027],
  ])("%s", (_, now, label, start, end) => {
    expect(tokyoMonthOf(now)).toEqual({ label, startMs: start, endMs: end });
  });
});

describe("canStartJob", () => {
  it.each([
    ["上限ちょうどなら始める（換算の丸め誤差を許す）", 3, 1 / 3, true],
    ["上限より少なければ始める", 2, 1 / 3, true],
    ["上限を超えるなら始めない", 3, 0.34, false],
    ["使っていなければ、上限以下の見積もりで始める", 0, 3, true],
    ["見積もりが0でも、すでに超えていれば始めない", 3.4, 0, false],
  ])("%s", (_, settled, estimate, expected) => {
    expect(canStartJob(settled, estimate, SETTINGS)).toBe(expected);
  });
});

describe("remainingYen", () => {
  it("上限から当月の使用額（円）を引く", () => {
    expect(remainingYen(1, SETTINGS)).toBe(350);
    expect(remainingYen(4, SETTINGS)).toBe(-100);
  });
});
