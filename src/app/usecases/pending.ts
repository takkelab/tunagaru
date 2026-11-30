// 名寄せ待ちの線の確定と、別名の追加（docs/spec/data.md#主体、docs/spec/screens.md#s7-名寄せ待ちの一覧、ADR 0023）

import { nameKey } from "../../domain/name-key.ts";
import { conflict, notFound } from "../errors.ts";
import type { AliasInput, EdgeRecord } from "../ports/repo.ts";
import { addEvidenceToEdge, settleNewEdgeStatus } from "./edges.ts";
import { requireEntity } from "./entities.ts";
import type { ResolutionDeps } from "./resolve-entity.ts";
import { resolveWork } from "./resolve-work.ts";

export type PendingResolved =
  | { kind: "resolved"; edgeId: string; status: EdgeRecord["status"]; mergedInto: boolean }
  /** 相手が本人自身だった。線は名寄せ待ちのまま残す */
  | { kind: "skipped_self" };

/**
 * 名寄せ待ちの線の相手を entityId に確定する。
 * 同じ相手への確定した線がすでにあれば、根拠をそちらに移して名寄せ待ちの線を消す。作品名のある根拠は、作品の名寄せもする
 */
export async function resolvePendingEdge(
  deps: ResolutionDeps,
  edgeId: string,
  entityId: string,
): Promise<PendingResolved> {
  const pending = deps.repo.getEdge(edgeId);
  if (pending?.status !== "pending_resolution") {
    if (!pending) throw notFound(`線 ${edgeId} がありません`);
    throw conflict(`線 ${edgeId} は名寄せ待ちではありません`);
  }
  requireEntity(deps.repo, entityId);
  if (pending.subjectId === entityId) return { kind: "skipped_self" };

  // 作品の名寄せ（Wikidata を呼ぶことがある）は、書き込みの前に済ませる
  const works = new Map<string, string>();
  for (const ev of deps.repo.listEvidence(edgeId)) {
    if (ev.workTitleRaw === null || ev.workId !== null) continue;
    const work = await resolveWork(deps, entityId, ev.workTitleRaw);
    if (work.kind === "resolved") works.set(ev.id, work.workId);
  }

  const now = deps.clock.now().toISOString();
  return deps.repo.transaction(() => {
    for (const [evidenceId, workId] of works) deps.repo.setEvidenceWork(evidenceId, workId);
    const target = deps.repo.findEdge(
      pending.subjectId,
      entityId,
      pending.polarity,
      pending.attribution,
    );
    if (target === null) {
      deps.repo.updateEdge(edgeId, { objectId: entityId, status: "unverified", updatedAt: now });
      const status = settleNewEdgeStatus(
        deps.repo,
        { ...pending, objectId: entityId, status: "unverified" },
        now,
      );
      return { kind: "resolved", edgeId, status, mergedInto: false };
    }
    let status = target.status;
    for (const ev of deps.repo.listEvidence(edgeId)) {
      deps.repo.deleteEvidence(ev.id);
      status = addEvidenceToEdge(deps.repo, { ...target, status }, ev, now);
    }
    deps.repo.deleteEdge(edgeId);
    return { kind: "resolved", edgeId: target.id, status, mergedInto: true };
  });
}

/**
 * 主体に別名を足し、その別名で語られた名寄せ待ちの線を、その主体に確定する（S4 の別名の追加）。
 * 戻り値は確定した線の数
 */
export async function addAlias(
  deps: ResolutionDeps,
  entityId: string,
  alias: AliasInput,
): Promise<{ resolvedEdges: number }> {
  requireEntity(deps.repo, entityId);
  deps.repo.transaction(() => deps.repo.addAliases(entityId, [alias]));

  const key = nameKey(alias.name);
  const matching = deps.repo
    .listPendingEdges()
    .filter((e) => deps.repo.listEvidence(e.id).some((ev) => nameKey(ev.objectNameRaw) === key));
  let resolvedEdges = 0;
  for (const edge of matching) {
    const result = await resolvePendingEdge(deps, edge.id, entityId);
    if (result.kind === "resolved") resolvedEdges++;
  }
  return { resolvedEdges };
}
