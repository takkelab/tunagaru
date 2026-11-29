// 作品の名寄せ（docs/spec/data.md#作品、ADR 0023）。相手の主体が決まってから行い、作品名だけでは決めない。
// 1. ローカルで、その主体を作り手に持ち題名が一致する作品 → 2. Wikidata で、その主体が作り手の候補 → 3. 決まらなければ作品なし

import { stripTitleBrackets, titleKey } from "../../domain/name-key.ts";
import { creatorRolesFor, decideOne, decideWorkCandidate } from "../../domain/resolution.ts";
import type { WorkRecord } from "../ports/repo.ts";
import { requireEntity } from "./entities.ts";
import { type ResolutionDeps, searchWikidataEntities } from "./resolve-entity.ts";

export type WorkResolution =
  | { kind: "resolved"; workId: string; via: "local" | "wikidata" }
  /** 決まらない。根拠には work_title_raw だけを残す */
  | { kind: "unresolved"; reason: "ambiguous" | "not_found" | "no_qid" | "wikidata_unavailable" };

export async function resolveWork(
  deps: ResolutionDeps,
  creatorId: string,
  title: string,
): Promise<WorkResolution> {
  const key = titleKey(title);
  const local = decideOne(
    deps.repo.listWorksByCreator(creatorId).filter((w) => titleKey(w.title) === key),
    (w) => w.id,
  );
  if (local.kind === "decided") return { kind: "resolved", workId: local.value.id, via: "local" };
  if (local.candidates.length >= 2) return { kind: "unresolved", reason: "ambiguous" };

  const creator = requireEntity(deps.repo, creatorId);
  if (creator.wikidataQid === null) return { kind: "unresolved", reason: "no_qid" };
  const creatorQid = creator.wikidataQid;

  let found: Awaited<ReturnType<typeof searchWikidataEntities>>;
  try {
    found = await searchWikidataEntities(deps.wikidata, stripTitleBrackets(title));
  } catch {
    return { kind: "unresolved", reason: "wikidata_unavailable" };
  }
  const decision = decideWorkCandidate(found, creatorQid);
  if (decision.kind === "undecided") {
    return {
      kind: "unresolved",
      reason: decision.candidates.length >= 2 ? "ambiguous" : "not_found",
    };
  }

  const candidate = decision.value;
  const roles = creatorRolesFor(candidate, creatorQid);
  const workId = deps.repo.transaction(() => {
    const existing = deps.repo.findWorkByQid(candidate.qid);
    const work: WorkRecord = existing ?? {
      id: deps.ids.newId("work"),
      title: candidate.labels.ja ?? candidate.labels.en ?? stripTitleBrackets(title),
      wikidataQid: candidate.qid,
      createdAt: deps.clock.now().toISOString(),
    };
    if (!existing) deps.repo.insertWork(work);
    deps.repo.addWorkCreators(
      work.id,
      roles.map((role) => ({ entityId: creatorId, role })),
    );
    return work.id;
  });
  return { kind: "resolved", workId, via: "wikidata" };
}
