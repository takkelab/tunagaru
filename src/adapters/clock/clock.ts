// Clock ポートの実装
import type { Clock } from "../../app/ports/clock.ts";

export const systemClock: Clock = { now: () => new Date() };

/** テストと再現用。常に同じ時刻を返す */
export function fixedClock(iso: string): Clock {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) throw new Error(`時刻として読めません: ${iso}`);
  return { now: () => new Date(time) };
}
