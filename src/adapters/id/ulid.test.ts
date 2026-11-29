import { describe, expect, it } from "vitest";
import type { Clock } from "../../app/ports/clock.ts";
import { encodeUlid, sequentialIds, ulidGenerator } from "./ulid.ts";

// adapters 同士は import できない（R3）ので、clock のアダプタは使わない
const fixedClock = (iso: string): Clock => ({ now: () => new Date(iso) });

describe("encodeUlid", () => {
  it.each([
    [0, new Uint8Array(10), "00000000000000000000000000"],
    [2 ** 48 - 1, new Uint8Array(10).fill(255), "7ZZZZZZZZZZZZZZZZZZZZZZZZZ"],
    // ULID の仕様の例（時刻 1469918176385 = 01ARYZ6S41）
    [1469918176385, new Uint8Array(10), "01ARYZ6S410000000000000000"],
  ])("時刻 %d", (time, random, expected) => {
    expect(encodeUlid(time, random)).toBe(expected);
  });

  it.each([-1, 2 ** 48, 1.5])("時刻 %d は拒否する", (time) => {
    expect(() => encodeUlid(time, new Uint8Array(10))).toThrow("ULID の時刻にできません");
  });

  it("乱数が10バイトでなければ拒否する", () => {
    expect(() => encodeUlid(0, new Uint8Array(9))).toThrow("10バイト");
  });
});

describe("ulidGenerator", () => {
  it("接頭辞を付け、時刻の順に並ぶ", () => {
    const random = () => new Uint8Array(10);
    const a = ulidGenerator(fixedClock("2026-01-01T00:00:00Z"), random).newId("entity");
    const b = ulidGenerator(fixedClock("2026-01-02T00:00:00Z"), random).newId("entity");
    expect(a).toMatch(/^ent_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(a < b).toBe(true);
  });

  it("既定では毎回違う乱数を使う", () => {
    const ids = ulidGenerator(fixedClock("2026-01-01T00:00:00Z"));
    expect(ids.newId("edge")).not.toBe(ids.newId("edge"));
  });
});

describe("sequentialIds", () => {
  it("接頭辞ごとに連番を返す", () => {
    const ids = sequentialIds();
    expect([ids.newId("entity"), ids.newId("entity"), ids.newId("work")]).toEqual([
      "ent_0001",
      "ent_0002",
      "wrk_0001",
    ]);
  });
});
