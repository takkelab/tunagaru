// 主体の検索と作成（docs/spec/api.md の GET /api/search・POST /api/entities、docs/spec/screens.md#s1-起点の追加）
import { type EntityKind, isPersonOrGroup } from "../../domain/entity.ts";
import { nameKey } from "../../domain/name-key.ts";
import { AppError, notFound, upstream } from "../errors.ts";
import type { EntityRecord } from "../ports/repo.ts";
import { createLocalEntity, ensureEntityFromWikidata } from "./entities.ts";
import { type ResolutionDeps, searchWikidataEntities } from "./resolve-entity.ts";
import { canonicalEntity, type EntitySummary, toSummary } from "./views.ts";

export type Candidate = { qid: string; label: string; description: string | null };

export type SearchResult = { local: EntitySummary[]; wikidata: Candidate[] };

const QID = /^Q[1-9]\d*$/;

/** ローカルの主体を先に、Wikidata の人物・グループを後に返す（ローカルにある QID は Wikidata 側から除く） */
export async function searchEntities(deps: ResolutionDeps, query: string): Promise<SearchResult> {
  const q = query.trim();
  if (q === "") throw new AppError("validation", "検索語を入れてください");
  const local: EntityRecord[] = [];
  const add = (e: EntityRecord | null) => {
    if (e && !local.some((x) => x.id === e.id)) local.push(e);
  };
  if (QID.test(q)) add(deps.repo.findEntityByQid(q));
  for (const id of deps.repo.findEntityIdsByAliasKey(nameKey(q))) {
    add(canonicalEntity(deps.repo, id).entity);
  }

  const localQids = new Set(local.map((e) => e.wikidataQid));
  const found = await upstream("Wikidata", () =>
    QID.test(q) ? deps.wikidata.getEntities([q]) : searchWikidataEntities(deps.wikidata, q),
  );
  const wikidata = found
    .filter((e) => isPersonOrGroup(e) && !localQids.has(e.qid))
    .map((e) => ({
      qid: e.qid,
      label: e.labels.ja ?? e.labels.en ?? e.qid,
      description: e.descriptions.ja ?? e.descriptions.en,
    }));
  return { local: local.map(toSummary), wikidata };
}

export type CreateEntityInput =
  | { wikidataQid: string }
  | { displayName: string; kind: EntityKind; lang?: string };

/** 候補から主体を作る。同じ QID の主体がすでにあれば、それを返す */
export async function createEntity(
  deps: ResolutionDeps,
  input: CreateEntityInput,
): Promise<EntityRecord> {
  if ("displayName" in input) {
    const displayName = input.displayName.trim();
    if (displayName === "") throw new AppError("validation", "名前を入れてください");
    return createLocalEntity(deps, { displayName, kind: input.kind, lang: input.lang ?? "ja" });
  }
  const existing = deps.repo.findEntityByQid(input.wikidataQid);
  if (existing) return canonicalEntity(deps.repo, existing.id).entity;
  const [found] = await upstream("Wikidata", () => deps.wikidata.getEntities([input.wikidataQid]));
  if (!found) throw notFound(`Wikidata に ${input.wikidataQid} がありません`);
  return ensureEntityFromWikidata(deps, found);
}
