// 名前か QID から人物を1人に決める（pnpm cli seed・investigate。docs/spec/screens.md#s1-起点の追加）。
// ローカルの主体を先に探し、なければ Wikidata を探す。決まらなければ候補を返し、QID で選び直してもらう
import { isPersonOrGroup } from "../../domain/entity.ts";
import { nameKey } from "../../domain/name-key.ts";
import type { EntityRecord } from "../ports/repo.ts";
import type { WikidataEntity } from "../ports/wikidata.ts";
import { ensureEntityFromWikidata } from "./entities.ts";
import { type ResolutionDeps, searchWikidataEntities } from "./resolve-entity.ts";

const QID = /^Q[1-9]\d*$/;
/** プロンプトの「取材対象」に入れる名前の上限（Wikidata の別名は多いことがある） */
export const MAX_SUBJECT_NAMES = 5;

export type PersonCandidate = { qid: string | null; label: string; description: string | null };

export type PersonLookup =
  | { kind: "local"; entity: EntityRecord }
  /** Wikidata で1人に決まった（ローカルにはまだない） */
  | { kind: "wikidata"; entity: WikidataEntity }
  | { kind: "ambiguous"; candidates: PersonCandidate[] }
  | { kind: "not_found" };

function fromWikidata(e: WikidataEntity): PersonCandidate {
  return {
    qid: e.qid,
    label: e.labels.ja ?? e.labels.en ?? e.qid,
    description: e.descriptions.ja ?? e.descriptions.en,
  };
}

function fromLocal(e: EntityRecord): PersonCandidate {
  return { qid: e.wikidataQid, label: e.displayName, description: e.description };
}

export async function lookupPerson(deps: ResolutionDeps, query: string): Promise<PersonLookup> {
  const q = query.trim();
  if (QID.test(q)) {
    const local = deps.repo.findEntityByQid(q);
    if (local) return { kind: "local", entity: local };
    const [found] = await deps.wikidata.getEntities([q]);
    return found ? { kind: "wikidata", entity: found } : { kind: "not_found" };
  }

  const locals = deps.repo
    .findEntityIdsByAliasKey(nameKey(q))
    .map((id) => deps.repo.getEntity(id))
    .filter((e): e is EntityRecord => e !== null);
  const [onlyLocal] = locals;
  if (locals.length === 1 && onlyLocal) return { kind: "local", entity: onlyLocal };
  if (locals.length > 1) return { kind: "ambiguous", candidates: locals.map(fromLocal) };

  const people = (await searchWikidataEntities(deps.wikidata, q)).filter(isPersonOrGroup);
  const [onlyRemote] = people;
  if (people.length === 1 && onlyRemote) return { kind: "wikidata", entity: onlyRemote };
  if (people.length > 1) return { kind: "ambiguous", candidates: people.map(fromWikidata) };
  return { kind: "not_found" };
}

/** 決まった人物のローカルの主体（Wikidata の人物なら、ここで作る） */
export function materializePerson(
  deps: ResolutionDeps,
  found: Extract<PersonLookup, { kind: "local" | "wikidata" }>,
): EntityRecord {
  return found.kind === "local" ? found.entity : ensureEntityFromWikidata(deps, found.entity);
}

/** 表示と抽出のプロンプト（取材対象）に使う名前。表示名を先に、重複は除く */
export function namesOf(deps: ResolutionDeps, found: PersonLookup): string[] {
  if (found.kind === "local") {
    const names = [
      found.entity.displayName,
      ...deps.repo.listAliases(found.entity.id).map((a) => a.name),
    ];
    return [...new Set(names)].slice(0, MAX_SUBJECT_NAMES);
  }
  if (found.kind === "wikidata") {
    const e = found.entity;
    const names = [e.labels.ja, e.labels.en, ...e.aliases.map((a) => a.name)];
    return [...new Set(names.filter((n): n is string => n !== null))].slice(0, MAX_SUBJECT_NAMES);
  }
  return [];
}

/** プロンプトの「取材対象」に入れる名前（表示名と別名。重複を除く） */
export function subjectNamesOf(
  deps: Pick<ResolutionDeps, "repo">,
  entityId: string,
  displayName: string,
): string[] {
  const names = [displayName, ...deps.repo.listAliases(entityId).map((a) => a.name)];
  return [...new Set(names)].slice(0, MAX_SUBJECT_NAMES);
}
