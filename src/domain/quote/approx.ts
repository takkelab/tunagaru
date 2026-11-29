// あいまい一致の探索（docs/spec/data.md#引用照合 の手順3）。
// 本文 text の部分文字列のうち、pattern との編集距離が最小のものを探す（長さは pattern の±tolerance）。

export type ApproxHit = {
  /** 編集距離 */
  distance: number;
  /** text 上の範囲 [start, end) */
  start: number;
  end: number;
};

/**
 * 近似文字列照合（Sellers のアルゴリズム）。開始位置を列ごとに持ち回り、
 * 終了位置ごとに最良の開始位置を求める。計算量は O(text.length × pattern.length)。
 */
export function approxSearch(text: string, pattern: string, tolerance: number): ApproxHit | null {
  const m = pattern.length;
  if (m === 0) return null;
  const minLen = Math.floor(m * (1 - tolerance));
  const maxLen = Math.ceil(m * (1 + tolerance));

  let prevCost = new Int32Array(m + 1);
  let prevStart = new Int32Array(m + 1);
  let cost = new Int32Array(m + 1);
  let start = new Int32Array(m + 1);
  for (let i = 0; i <= m; i++) prevCost[i] = i;

  let best: ApproxHit | null = null;
  for (let j = 1; j <= text.length; j++) {
    cost[0] = 0;
    start[0] = j;
    const t = text[j - 1];
    for (let i = 1; i <= m; i++) {
      const sub = (prevCost[i - 1] as number) + (pattern[i - 1] === t ? 0 : 1);
      const del = (prevCost[i] as number) + 1;
      const ins = (cost[i - 1] as number) + 1;
      if (sub <= del && sub <= ins) {
        cost[i] = sub;
        start[i] = prevStart[i - 1] as number;
      } else if (del <= ins) {
        cost[i] = del;
        start[i] = prevStart[i] as number;
      } else {
        cost[i] = ins;
        start[i] = start[i - 1] as number;
      }
    }
    const distance = cost[m] as number;
    const s = start[m] as number;
    const len = j - s;
    if (len >= minLen && len <= maxLen && (best === null || distance < best.distance)) {
      best = { distance, start: s, end: j };
    }
    [prevCost, cost] = [cost, prevCost];
    [prevStart, start] = [start, prevStart];
  }
  return best;
}
