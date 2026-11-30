// 調査ジョブ・費用・抽出の記録のポート（docs/spec/data.md#テーブル、#予算、#キャッシュ）。実装は src/adapters/db/
import type { CostKind, CostState, JobState } from "../../domain/job.ts";

export type JobRecord = {
  id: string;
  entityId: string;
  /** 調べる出典（InvestigationSource[]）の JSON */
  sourcesJson: string;
  state: JobState;
  estimateUsd: number;
  error: string | null;
  /** 終わったジョブの結果（JobResult）の JSON。終わるまでは null */
  resultJson: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CostRecord = {
  id: string;
  jobId: string | null;
  runId: string | null;
  kind: CostKind;
  usd: number;
  state: CostState;
  createdAt: string;
};

export type ExtractionRunRecord = {
  id: string;
  sourceDocId: string;
  model: string;
  promptVersion: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUsd: number;
  droppedQuoteCount: number;
  fuzzyMatchCount: number;
  createdAt: string;
};

export interface JobRepo {
  insertJob(job: JobRecord): void;
  getJob(id: string): JobRecord | null;
  updateJob(
    id: string,
    patch: Partial<Pick<JobRecord, "state" | "estimateUsd" | "error" | "resultJson" | "updatedAt">>,
  ): void;
  /** いちばん古い queued のジョブ */
  nextQueuedJob(): JobRecord | null;
  listJobsByState(state: JobState): JobRecord[];
  /** created_at が [fromIso, toIso) に入るジョブ（作った順） */
  listJobsCreatedBetween(fromIso: string, toIso: string): JobRecord[];
}

export interface CostRepo {
  insertCost(cost: CostRecord): void;
  /** created_at が [fromIso, toIso) に入る、その状態の費用の合計（米ドル） */
  sumCosts(state: CostState, fromIso: string, toIso: string): number;
  listCostsByJob(jobId: string): CostRecord[];
}

export interface ExtractionRunRepo {
  insertRun(run: ExtractionRunRecord): void;
  /** キャッシュキー（本文の content_hash × model × prompt_version）が同じ、いちばん新しい記録 */
  findRun(contentHash: string, model: string, promptVersion: string): ExtractionRunRecord | null;
}

/** 本文と抽出の出力を、data/ の下のファイルに保存する（全文は DB に入れない） */
export interface TextStore {
  write(path: string, text: string): void;
  /** なければ null */
  read(path: string): string | null;
}
