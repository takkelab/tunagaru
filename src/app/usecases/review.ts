// 線の確認と却下（docs/spec/data.md#却下の維持、docs/spec/screens.md#s5-根拠パネル右ドロワー）

import { conflict, notFound } from "../errors.ts";
import type { Clock } from "../ports/clock.ts";
import type { EdgeRecord, Repo } from "../ports/repo.ts";

export type ReviewDeps = { repo: Repo; clock: Clock };

function requireResolvedEdge(repo: Repo, edgeId: string): EdgeRecord & { objectId: string } {
  const edge = repo.getEdge(edgeId);
  if (!edge) throw notFound(`線 ${edgeId} がありません`);
  if (edge.objectId === null)
    throw conflict(`線 ${edgeId} は名寄せ待ちです。先に相手を確定してください`);
  return { ...edge, objectId: edge.objectId };
}

/** 本人が確かめた（approved にする） */
export function approveEdge(deps: ReviewDeps, edgeId: string): EdgeRecord {
  const edge = requireResolvedEdge(deps.repo, edgeId);
  const updatedAt = deps.clock.now().toISOString();
  deps.repo.updateEdge(edgeId, { status: "approved", updatedAt });
  return { ...edge, status: "approved", updatedAt };
}

/** 却下する。根拠ごとに却下の記録を残し、同じ引用の再抽出で線が復活しないようにする */
export function rejectEdge(
  deps: ReviewDeps,
  edgeId: string,
  reason: string | null = null,
): EdgeRecord {
  const edge = requireResolvedEdge(deps.repo, edgeId);
  const now = deps.clock.now().toISOString();
  deps.repo.transaction(() => {
    deps.repo.addRejectionKeys(
      deps.repo.listEvidence(edgeId).map((ev) => ({
        subjectId: edge.subjectId,
        objectId: edge.objectId,
        quoteHash: ev.quoteHash,
        reason,
        createdAt: now,
      })),
    );
    deps.repo.updateEdge(edgeId, { status: "rejected", updatedAt: now });
  });
  return { ...edge, status: "rejected", updatedAt: now };
}
