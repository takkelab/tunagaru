// 作品の詳細と「気になる」（docs/spec/api.md の /api/works、docs/spec/screens.md#s9-気になる作品）
import type { CreatorRole } from "../../domain/creator-role.ts";
import { type ExternalLink, workLinks } from "../../domain/evidence-view.ts";
import { type Page, paginate } from "../../domain/page.ts";
import { notFound } from "../errors.ts";
import type { Clock } from "../ports/clock.ts";
import type { Repo, WorkRecord } from "../ports/repo.ts";
import { canonicalEntity, type EntitySummary, summaryOf, toSummary } from "./views.ts";

export type WorkView = {
  id: string;
  title: string;
  wikidataQid: string | null;
  creators: { entity: EntitySummary; role: CreatorRole }[];
  /** その作品を挙げた起点 */
  seeds: EntitySummary[];
  links: ExternalLink[];
  curious: boolean;
  curiousAt: string | null;
};

function requireWork(repo: Repo, workId: string): WorkRecord {
  const work = repo.getWork(workId);
  if (!work) throw notFound(`作品 ${workId} がありません`);
  return work;
}

export function workView(repo: Repo, workId: string): WorkView {
  const work = requireWork(repo, workId);
  const seeds = new Map<string, EntitySummary>();
  for (const ev of repo.listEvidenceByWork(work.id)) {
    const edge = repo.getEdge(ev.edgeId);
    if (!edge) continue;
    const { entity } = canonicalEntity(repo, edge.subjectId);
    if (entity.seedAt !== null) seeds.set(entity.id, toSummary(entity));
  }
  const curiousAt = repo.getWorkMark(work.id);
  return {
    id: work.id,
    title: work.title,
    wikidataQid: work.wikidataQid,
    creators: repo
      .listWorkCreators(work.id)
      .map((c) => ({ entity: summaryOf(repo, c.entityId), role: c.role })),
    seeds: [...seeds.values()].sort((a, b) => (a.displayName < b.displayName ? -1 : 1)),
    links: workLinks(work.wikidataQid),
    curious: curiousAt !== null,
    curiousAt,
  };
}

export function setCurious(
  deps: { repo: Repo; clock: Clock },
  workId: string,
  curious: boolean,
): WorkView {
  requireWork(deps.repo, workId);
  deps.repo.setWorkMark(workId, curious ? deps.clock.now().toISOString() : null);
  return workView(deps.repo, workId);
}

/** 「気になる」を付けた作品。付けた日の新しい順 */
export function curiousWorks(repo: Repo, offset: number, limit: number): Page<WorkView> {
  const page = paginate(repo.listMarkedWorks(), offset, limit);
  return { items: page.items.map((m) => workView(repo, m.workId)), nextCursor: page.nextCursor };
}
