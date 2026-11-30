// 主体を作る・起点にするユースケース（docs/spec/data.md#名寄せ、docs/spec/screens.md#s1-起点の追加）

import { type EntityKind, entityKindOf } from "../../domain/entity.ts";
import { notFound } from "../errors.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/ids.ts";
import type { AliasInput, EntityRecord, Repo } from "../ports/repo.ts";
import type { WikidataEntity } from "../ports/wikidata.ts";

export type EntityDeps = { repo: Repo; ids: IdGenerator; clock: Clock };

/** Wikidata の主体から、別名にする名前（ラベルと別名。重複は除く） */
function aliasesOf(entity: WikidataEntity): AliasInput[] {
  const names: AliasInput[] = [];
  if (entity.labels.ja) names.push({ name: entity.labels.ja, lang: "ja" });
  if (entity.labels.en) names.push({ name: entity.labels.en, lang: "en" });
  for (const a of entity.aliases) names.push({ name: a.name, lang: a.lang });
  return names;
}

/**
 * Wikidata の主体に対応するローカルの主体を返す。なければ作る（同じ QID の主体は1つだけ）。
 * extraAliases（LLM が返した名前など）は、どちらの場合も別名に足す
 */
export function ensureEntityFromWikidata(
  deps: EntityDeps,
  entity: WikidataEntity,
  extraAliases: readonly AliasInput[] = [],
): EntityRecord {
  return deps.repo.transaction(() => {
    const existing = deps.repo.findEntityByQid(entity.qid);
    if (existing) {
      deps.repo.addAliases(existing.id, extraAliases);
      return existing;
    }
    const record: EntityRecord = {
      id: deps.ids.newId("entity"),
      kind: entityKindOf(entity),
      wikidataQid: entity.qid,
      displayName: entity.labels.ja ?? entity.labels.en ?? entity.qid,
      description: entity.descriptions.ja ?? entity.descriptions.en,
      seedAt: null,
      redirectTo: null,
      createdAt: deps.clock.now().toISOString(),
    };
    deps.repo.insertEntity(record, [...aliasesOf(entity), ...extraAliases]);
    return record;
  });
}

/** QID のないローカルの主体を作る（S2 の「ローカル人物として作成」） */
export function createLocalEntity(
  deps: EntityDeps,
  input: { displayName: string; kind: EntityKind; lang: string },
): EntityRecord {
  const record: EntityRecord = {
    id: deps.ids.newId("entity"),
    kind: input.kind,
    wikidataQid: null,
    displayName: input.displayName,
    description: null,
    seedAt: null,
    redirectTo: null,
    createdAt: deps.clock.now().toISOString(),
  };
  deps.repo.transaction(() =>
    deps.repo.insertEntity(record, [{ name: input.displayName, lang: input.lang }]),
  );
  return record;
}

/** 起点に追加する。すでに起点なら、追加した時刻は変えない */
export function addSeed(deps: EntityDeps, entityId: string): EntityRecord {
  const entity = requireEntity(deps.repo, entityId);
  if (entity.seedAt !== null) return entity;
  const seedAt = deps.clock.now().toISOString();
  deps.repo.setSeedAt(entityId, seedAt);
  return { ...entity, seedAt };
}

/** 起点から外す。線と根拠は消さない */
export function removeSeed(deps: Pick<EntityDeps, "repo">, entityId: string): EntityRecord {
  const entity = requireEntity(deps.repo, entityId);
  deps.repo.setSeedAt(entityId, null);
  return { ...entity, seedAt: null };
}

export function requireEntity(repo: Repo, entityId: string): EntityRecord {
  const entity = repo.getEntity(entityId);
  if (!entity) throw notFound(`主体 ${entityId} がありません`);
  return entity;
}
