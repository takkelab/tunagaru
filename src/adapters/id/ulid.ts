// IdGenerator ポートの実装。ULID（時刻48ビット＋乱数80ビットを Crockford の Base32 で26文字）に接頭辞を付ける
import { randomBytes } from "node:crypto";
import type { Clock } from "../../app/ports/clock.ts";
import type { IdGenerator } from "../../app/ports/ids.ts";
import { ID_PREFIXES, type IdKind } from "../../domain/ids.ts";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 時刻（ミリ秒）と10バイトの乱数から ULID を作る */
export function encodeUlid(timeMs: number, random: Uint8Array): string {
  if (!Number.isInteger(timeMs) || timeMs < 0 || timeMs >= 2 ** 48) {
    throw new Error(`ULID の時刻にできません: ${timeMs}`);
  }
  if (random.length !== 10) throw new Error("ULID の乱数は10バイトです");
  let time = "";
  let t = timeMs;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  // 80ビットを5ビットずつ16文字にする
  let bits = 0n;
  for (const b of random) bits = (bits << 8n) | BigInt(b);
  let rand = "";
  for (let i = 0; i < 16; i++) {
    rand = ALPHABET[Number(bits & 31n)] + rand;
    bits >>= 5n;
  }
  return time + rand;
}

export function ulidGenerator(
  clock: Clock,
  random: (size: number) => Uint8Array = randomBytes,
): IdGenerator {
  return {
    newId: (kind: IdKind) =>
      `${ID_PREFIXES[kind]}_${encodeUlid(clock.now().getTime(), random(10))}`,
  };
}

/** テスト用。接頭辞ごとの連番（ent_0001 など）を返す */
export function sequentialIds(): IdGenerator {
  const counters = new Map<IdKind, number>();
  return {
    newId: (kind) => {
      const n = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, n);
      return `${ID_PREFIXES[kind]}_${String(n).padStart(4, "0")}`;
    },
  };
}
