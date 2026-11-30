// 起点の一覧（docs/spec/api.md の GET /api/seeds、docs/spec/screens.md#s4-棚）
import type { PolarityDisplayOptions } from "../../domain/statement.ts";
import type { Repo } from "../ports/repo.ts";
import { getShelf } from "./overlaps.ts";
import { type EntitySummary, toSummary } from "./views.ts";

export type SeedRow = {
  entity: EntitySummary;
  /** 棚に出る作り手の数 */
  likeCount: number;
  /** 棚の根拠になった本文の数 */
  sourceCount: number;
  /** 調査のジョブが待っているか実行中か */
  investigating: boolean;
};

export function listSeeds(repo: Repo, options: PolarityDisplayOptions): SeedRow[] {
  const busy = new Set(
    [...repo.listJobsByState("queued"), ...repo.listJobsByState("running")].map((j) => j.entityId),
  );
  return repo.listSeeds().map((seed) => {
    const shelf = getShelf(repo, seed.id, options);
    const sources = new Set(shelf.flatMap((s) => s.evidence.map((e) => e.sourceDocId)));
    return {
      entity: toSummary(seed),
      likeCount: shelf.length,
      sourceCount: sources.size,
      investigating: busy.has(seed.id),
    };
  });
}
