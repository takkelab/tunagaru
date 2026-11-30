// 終わったジョブの結果（job.result_json）。出典ごとの件数と、そのジョブで新しく生まれた重なりの作り手。引用は入れない
import { COUNTED_STATUSES, countedPolarities, summarizeOverlaps } from "../../domain/overlap.ts";
import type { QueryRepo } from "../ports/repo.ts";
import type { SourceOutcome } from "./record-located.ts";

/** 実行中の段階（S6 の進捗。検索はステップ8で足す） */
export const JOB_STAGES = ["fetch", "extract", "resolve"] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export type JobResult = { sources: SourceOutcome[]; newOverlapCreatorIds: string[] };

/** 今の重なりの作り手（既定の表示。past_like は含めない） */
export function overlapCreatorIds(repo: QueryRepo): string[] {
  const edges = repo.listCountedEdges({
    statuses: COUNTED_STATUSES,
    polarities: countedPolarities({ includePastLike: false }),
  });
  return summarizeOverlaps(edges).map((o) => o.creatorId);
}

export function jobResultJson(
  sources: readonly SourceOutcome[],
  before: readonly string[],
  after: readonly string[],
): string {
  const result: JobResult = {
    sources: [...sources],
    newOverlapCreatorIds: after.filter((id) => !before.includes(id)),
  };
  return JSON.stringify(result);
}

/** 読めなければ null（古い形や壊れた値） */
export function parseJobResult(json: string | null): JobResult | null {
  if (json === null) return null;
  try {
    const value = JSON.parse(json) as Partial<JobResult>;
    return Array.isArray(value.sources) && Array.isArray(value.newOverlapCreatorIds)
      ? (value as JobResult)
      : null;
  } catch {
    return null;
  }
}
