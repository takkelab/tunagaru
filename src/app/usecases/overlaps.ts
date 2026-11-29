// 重なりの一覧と、起点の棚（docs/spec/data.md#重なり、docs/spec/screens.md#s3-重なりの一覧、#s4-棚）
import {
  buildShelf,
  COUNTED_STATUSES,
  countedPolarities,
  type OverlapSummary,
  type ShelfEntry,
  summarizeOverlaps,
} from "../../domain/overlap.ts";
import type { PolarityDisplayOptions } from "../../domain/statement.ts";
import type { EvidenceView, QueryRepo } from "../ports/repo.ts";

export type OverlapView = Omit<OverlapSummary, "seeds"> & {
  seeds: (OverlapSummary["seeds"][number] & { evidence: EvidenceView[] })[];
};

export type ShelfView = ShelfEntry & { evidence: EvidenceView[] };

function countedEdges(repo: QueryRepo, options: PolarityDisplayOptions) {
  return repo.listCountedEdges({
    statuses: COUNTED_STATUSES,
    polarities: countedPolarities(options),
  });
}

function evidenceByEdge(repo: QueryRepo, edgeIds: string[]): (ids: string[]) => EvidenceView[] {
  const views = repo.listEvidenceViews(edgeIds);
  return (ids) => views.filter((v) => ids.includes(v.edgeId));
}

/** 重なりの一覧。並び順は domain の compareOverlaps */
export function listOverlaps(repo: QueryRepo, options: PolarityDisplayOptions): OverlapView[] {
  const overlaps = summarizeOverlaps(countedEdges(repo, options));
  const evidenceOf = evidenceByEdge(
    repo,
    overlaps.flatMap((o) => o.seeds.flatMap((s) => s.edgeIds)),
  );
  return overlaps.map((o) => ({
    ...o,
    seeds: o.seeds.map((s) => ({ ...s, evidence: evidenceOf(s.edgeIds) })),
  }));
}

/** 起点1人の棚。並び順は domain の compareShelfEntries */
export function getShelf(
  repo: QueryRepo,
  seedId: string,
  options: PolarityDisplayOptions,
): ShelfView[] {
  const entries = buildShelf(seedId, countedEdges(repo, options));
  const evidenceOf = evidenceByEdge(
    repo,
    entries.flatMap((e) => e.edgeIds),
  );
  return entries.map((e) => ({ ...e, evidence: evidenceOf(e.edgeIds) }));
}
