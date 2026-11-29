// 線（edge）の状態と、根拠が増えたときの状態の決め方（docs/spec/data.md#列挙値、#却下の維持）

export const EDGE_STATUSES = ["unverified", "approved", "rejected", "pending_resolution"] as const;
export type EdgeStatus = (typeof EDGE_STATUSES)[number];

export const EDGE_ORIGINS = ["wikidata", "llm", "manual"] as const;
export type EdgeOrigin = (typeof EDGE_ORIGINS)[number];

export const QUOTE_MATCHES = ["exact", "fuzzy"] as const;

/**
 * すでにある線に、新しい根拠を足したあとの状態。
 * 却下済みの線は、同じ引用（却下の記録にある quote_hash）なら却下のまま、新しい引用なら判断し直すために unverified に戻す。
 * ほかの状態は変えない
 */
export function statusAfterNewEvidence(current: EdgeStatus, quoteWasRejected: boolean): EdgeStatus {
  if (current === "rejected" && !quoteWasRejected) return "unverified";
  return current;
}
