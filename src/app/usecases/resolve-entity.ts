// 主体の名寄せ（docs/spec/data.md#主体、ADR 0005）。
// 1. ローカルの別名で完全一致 → 2. Wikidata（日・英）を職業で絞る → 3. 決まらなければ名寄せ待ち。自動では統合しない
import { nameKey } from "../../domain/name-key.ts";
import { decideEntityCandidate, isCreatorLike } from "../../domain/resolution.ts";
import type { WikidataClient, WikidataEntity, WikidataLang } from "../ports/wikidata.ts";
import { type EntityDeps, ensureEntityFromWikidata } from "./entities.ts";

/** Wikidata の検索で、言語ごとに取る候補の数 */
export const ENTITY_SEARCH_LIMIT = 5;
/** S7 に出す候補の上限 */
export const MAX_PENDING_CANDIDATES = 5;
const SEARCH_LANGS: readonly WikidataLang[] = ["ja", "en"];

export type ResolutionDeps = EntityDeps & { wikidata: WikidataClient };

export type EntityCandidate = { qid: string; label: string | null; description: string | null };

export type EntityResolution =
  | { kind: "resolved"; entityId: string; via: "alias" | "wikidata" }
  | {
      kind: "pending";
      /** ambiguous: 候補が2件以上。not_found: 作り手らしい候補がない。wikidata_unavailable: Wikidata に接続できない */
      reason: "ambiguous" | "not_found" | "wikidata_unavailable";
      candidates: EntityCandidate[];
    };

/** 名前で Wikidata を検索し、見つかった主体の詳細を返す（日本語の結果を先に、重複は除く） */
export async function searchWikidataEntities(
  wikidata: WikidataClient,
  name: string,
  limit = ENTITY_SEARCH_LIMIT,
): Promise<WikidataEntity[]> {
  const qids: string[] = [];
  for (const language of SEARCH_LANGS) {
    for (const hit of await wikidata.searchEntities(name, { language, limit })) {
      if (!qids.includes(hit.qid)) qids.push(hit.qid);
    }
  }
  if (qids.length === 0) return [];
  const entities = await wikidata.getEntities(qids);
  // getEntities の返す順は保証されないので、検索の順に並べ直す
  return qids.flatMap((q) => entities.filter((e) => e.qid === q));
}

function toCandidate(entity: WikidataEntity): EntityCandidate {
  return {
    qid: entity.qid,
    label: entity.labels.ja ?? entity.labels.en,
    description: entity.descriptions.ja ?? entity.descriptions.en,
  };
}

export async function resolveEntityName(
  deps: ResolutionDeps,
  name: string,
  lang = "ja",
): Promise<EntityResolution> {
  const local = deps.repo.findEntityIdsByAliasKey(nameKey(name));
  const [only] = local;
  if (local.length === 1 && only !== undefined) {
    return { kind: "resolved", entityId: only, via: "alias" };
  }

  let found: WikidataEntity[];
  try {
    found = await searchWikidataEntities(deps.wikidata, name);
  } catch {
    // 調査そのものは止めず、S7 で選び直せるように名寄せ待ちにする
    return { kind: "pending", reason: "wikidata_unavailable", candidates: [] };
  }
  const decision = decideEntityCandidate(found);
  if (decision.kind === "decided") {
    const entity = ensureEntityFromWikidata(deps, decision.value, [{ name, lang }]);
    return { kind: "resolved", entityId: entity.id, via: "wikidata" };
  }
  return {
    kind: "pending",
    reason: found.filter(isCreatorLike).length >= 2 ? "ambiguous" : "not_found",
    candidates: decision.candidates.slice(0, MAX_PENDING_CANDIDATES).map(toCandidate),
  };
}
