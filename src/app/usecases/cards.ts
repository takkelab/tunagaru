// 重なりのカードと棚の API の形（docs/spec/api.md の GET /api/overlaps・GET /api/entities/:id/shelf）
import { type Page, paginate } from "../../domain/page.ts";
import type { PolarityDisplayOptions } from "../../domain/statement.ts";
import type { Repo } from "../ports/repo.ts";
import type { WikidataClient } from "../ports/wikidata.ts";
import { getShelf, listOverlaps, type OverlapView } from "./overlaps.ts";
import {
  canonicalEntity,
  type EntitySummary,
  type EvidenceItem,
  summaryOf,
  toEvidenceItem,
} from "./views.ts";

/** 作品が1つも挙がっていないカードに出す、代表作（P800）の上限 */
export const MAX_ENTRY_WORKS = 3;

export type WorkRef = { workId: string | null; title: string };

export type OverlapRow = {
  seed: EntitySummary;
  /** 行を選んだときに開く線（approved の線があればそれ） */
  edgeId: string;
  status: "approved" | "unverified";
  works: WorkRef[];
  /** 最初の根拠の引用 */
  snippet: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  startSec: number | null;
  caution: boolean;
  evidenceCount: number;
};

export type EntryWork = { wikidataQid: string; title: string };

export type OverlapCard = {
  creator: EntitySummary;
  seedCount: number;
  approvedSeedCount: number;
  evidenceCount: number;
  rows: OverlapRow[];
  entryWorks: EntryWork[];
};

export type ShelfItem = {
  creator: EntitySummary;
  edgeIds: string[];
  status: "approved" | "unverified";
  overlapSeedCount: number;
  otherSeeds: EntitySummary[];
  evidence: EvidenceItem[];
};

export type SourceSummary = {
  sourceDocId: string;
  title: string | null;
  url: string | null;
  fetchedAt: string;
  /** その本文を根拠にした、棚の作り手の数 */
  likeCount: number;
};

export type CardDeps = { repo: Repo; wikidata: WikidataClient };

function uniqueWorks(evidence: readonly EvidenceItem[]): WorkRef[] {
  const works: WorkRef[] = [];
  for (const { work } of evidence) {
    if (work && !works.some((w) => w.title === work.title && w.workId === work.workId)) {
      works.push(work);
    }
  }
  return works;
}

function toRow(repo: Repo, seed: OverlapView["seeds"][number]): OverlapRow {
  const evidence = seed.evidence.map(toEvidenceItem);
  const [first] = evidence;
  const approvedEdge = seed.edgeIds.find((id) => repo.getEdge(id)?.status === "approved");
  return {
    seed: summaryOf(repo, seed.seedId),
    edgeId: approvedEdge ?? seed.edgeIds[0] ?? "",
    status: seed.approved ? "approved" : "unverified",
    works: uniqueWorks(evidence),
    snippet: first?.quote ?? "",
    sourceUrl: first?.sourceUrl ?? null,
    sourceTitle: first?.sourceTitle ?? null,
    startSec: first?.startSec ?? null,
    caution: evidence.some((e) => e.caution),
    evidenceCount: seed.evidenceCount,
  };
}

/** 作り手の代表作。Wikidata に接続できなければ空にする（ローカルの表示は続ける） */
async function entryWorksOf(
  wikidata: WikidataClient,
  creatorQids: readonly string[],
): Promise<Map<string, EntryWork[]>> {
  const out = new Map<string, EntryWork[]>();
  if (creatorQids.length === 0) return out;
  try {
    const creators = await wikidata.getEntities([...creatorQids]);
    const workQids = [
      ...new Set(creators.flatMap((c) => c.notableWorks.slice(0, MAX_ENTRY_WORKS))),
    ];
    const works = workQids.length === 0 ? [] : await wikidata.getEntities(workQids);
    for (const c of creators) {
      out.set(
        c.qid,
        c.notableWorks.slice(0, MAX_ENTRY_WORKS).flatMap((q) => {
          const w = works.find((x) => x.qid === q);
          const title = w?.labels.ja ?? w?.labels.en;
          return title ? [{ wikidataQid: q, title }] : [];
        }),
      );
    }
  } catch {
    return new Map();
  }
  return out;
}

export async function overlapCards(
  deps: CardDeps,
  options: PolarityDisplayOptions,
  offset: number,
  limit: number,
): Promise<Page<OverlapCard> & { totalCount: number }> {
  const all = listOverlaps(deps.repo, options);
  const page = paginate(all, offset, limit);
  const cards = page.items.map((o) => ({
    creator: summaryOf(deps.repo, o.creatorId),
    seedCount: o.seedCount,
    approvedSeedCount: o.approvedSeedCount,
    evidenceCount: o.evidenceCount,
    rows: o.seeds.map((s) => toRow(deps.repo, s)),
    entryWorks: [] as EntryWork[],
  }));
  const needEntry = cards.filter((c) => c.rows.every((r) => r.works.length === 0));
  const qids = needEntry.flatMap((c) => (c.creator.wikidataQid ? [c.creator.wikidataQid] : []));
  const entry = await entryWorksOf(deps.wikidata, qids);
  for (const c of needEntry) c.entryWorks = entry.get(c.creator.wikidataQid ?? "") ?? [];
  return { items: cards, nextCursor: page.nextCursor, totalCount: all.length };
}

export function shelfPage(
  repo: Repo,
  entityId: string,
  options: PolarityDisplayOptions,
  offset: number,
  limit: number,
): Page<ShelfItem> & { sources: SourceSummary[] } {
  const { entity } = canonicalEntity(repo, entityId);
  const all = getShelf(repo, entity.id, options).map((s) => ({
    creator: summaryOf(repo, s.creatorId),
    edgeIds: s.edgeIds,
    status: s.approved ? ("approved" as const) : ("unverified" as const),
    overlapSeedCount: s.overlapSeedCount,
    otherSeeds: s.otherSeeds.map((o) => summaryOf(repo, o.seedId)),
    evidence: s.evidence.map(toEvidenceItem),
  }));
  const page = paginate(all, offset, limit);
  return { ...page, sources: sourceSummaries(repo, all) };
}

function sourceSummaries(repo: Repo, items: readonly ShelfItem[]): SourceSummary[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    for (const id of new Set(item.evidence.map((e) => e.sourceDocId))) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return [...counts]
    .flatMap(([id, likeCount]) => {
      const doc = repo.getSourceDoc(id);
      return doc
        ? [{ sourceDocId: id, title: doc.title, url: doc.url, fetchedAt: doc.fetchedAt, likeCount }]
        : [];
    })
    .sort((a, b) =>
      a.fetchedAt === b.fetchedAt
        ? a.sourceDocId < b.sourceDocId
          ? -1
          : 1
        : a.fetchedAt < b.fetchedAt
          ? 1
          : -1,
    );
}
