// 調査ジョブと費用の列挙値（docs/spec/data.md#テーブル、#予算）
export const JOB_STATES = ["queued", "running", "done", "failed", "budget_exceeded"] as const;
export type JobState = (typeof JOB_STATES)[number];

export const COST_KINDS = ["llm", "search"] as const;
export type CostKind = (typeof COST_KINDS)[number];

/** reserved と released は、ジョブを並行させるときに使う（試作品では settled だけ） */
export const COST_STATES = ["reserved", "settled", "released"] as const;
export type CostState = (typeof COST_STATES)[number];
