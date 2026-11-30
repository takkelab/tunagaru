// API と画面に返す形の部品（docs/spec/api.md）。contract の Zod スキーマと同じ形にする（server のテストで検証する）

import type { EntityKind } from "../../domain/entity.ts";
import { type ExternalLink, entityLinks, needsCaution } from "../../domain/evidence-view.ts";
import type { QuoteMatch } from "../../domain/quote/locate.ts";
import type { Attribution } from "../../domain/statement.ts";
import { notFound } from "../errors.ts";
import type { AliasInput, EntityRecord, EvidenceView, Repo } from "../ports/repo.ts";

export type EntitySummary = {
  id: string;
  kind: EntityKind;
  displayName: string;
  wikidataQid: string | null;
  description: string | null;
  isSeed: boolean;
};

export type EntityDetail = EntitySummary & {
  seedAt: string | null;
  aliases: AliasInput[];
  /** グループの所属（ステップ10で入れる。それまでは空） */
  memberOf: EntitySummary[];
  members: EntitySummary[];
  links: ExternalLink[];
  /** 統合された主体を指定したときの、指定した ID */
  redirectedFrom: string | null;
};

export type EvidenceItem = {
  evidenceId: string;
  edgeId: string;
  quote: string;
  match: QuoteMatch;
  attribution: Attribution;
  /** あいまい一致か第三者の記述（「要注意」の印） */
  caution: boolean;
  startSec: number | null;
  sourceDocId: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  work: { workId: string | null; title: string } | null;
};

export function toSummary(e: EntityRecord): EntitySummary {
  return {
    id: e.id,
    kind: e.kind,
    displayName: e.displayName,
    wikidataQid: e.wikidataQid,
    description: e.description,
    isSeed: e.seedAt !== null,
  };
}

export function toEvidenceItem(v: EvidenceView): EvidenceItem {
  return {
    evidenceId: v.evidenceId,
    edgeId: v.edgeId,
    quote: v.quote,
    match: v.match,
    attribution: v.attribution,
    caution: needsCaution(v),
    startSec: v.startSec,
    sourceDocId: v.sourceDocId,
    sourceUrl: v.sourceUrl,
    sourceTitle: v.sourceTitle,
    work: v.workTitle === null ? null : { workId: v.workId, title: v.workTitle },
  };
}

/** 統合先をたどった主体。なければ not_found */
export function canonicalEntity(
  repo: Pick<Repo, "getEntity">,
  id: string,
): { entity: EntityRecord; redirectedFrom: string | null } {
  let entity = repo.getEntity(id);
  if (!entity) throw notFound(`主体 ${id} がありません`);
  const seen = new Set([entity.id]);
  while (entity.redirectTo !== null) {
    const next = repo.getEntity(entity.redirectTo);
    if (!next || seen.has(next.id)) break;
    seen.add(next.id);
    entity = next;
  }
  return { entity, redirectedFrom: entity.id === id ? null : id };
}

export function summaryOf(repo: Pick<Repo, "getEntity">, id: string): EntitySummary {
  return toSummary(canonicalEntity(repo, id).entity);
}

export function entityDetail(repo: Repo, id: string): EntityDetail {
  const { entity, redirectedFrom } = canonicalEntity(repo, id);
  return {
    ...toSummary(entity),
    seedAt: entity.seedAt,
    aliases: repo.listAliases(entity.id).filter((a) => a.lang !== "und"),
    memberOf: [],
    members: [],
    links: entityLinks(entity.wikidataQid),
    redirectedFrom,
  };
}
