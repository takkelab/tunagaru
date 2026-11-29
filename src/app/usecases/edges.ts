// 線と根拠の書き込み（docs/spec/data.md#却下の維持）。どれも transaction の中で呼ぶ
import { type EdgeStatus, statusAfterNewEvidence } from "../../domain/edge.ts";
import type { Attribution, Polarity } from "../../domain/statement.ts";
import type { EdgeRecord, EvidenceRecord, Repo } from "../ports/repo.ts";

/** 同じ出典の同じ引用の根拠が、すでにその線にあるか（再抽出で根拠を重ねないため） */
export function hasSameEvidence(
  repo: Repo,
  edgeId: string,
  evidence: Pick<EvidenceRecord, "sourceDocId" | "quoteHash">,
): boolean {
  return repo
    .listEvidence(edgeId)
    .some((e) => e.sourceDocId === evidence.sourceDocId && e.quoteHash === evidence.quoteHash);
}

/**
 * 確定した線に根拠を足し、却下の維持の規則で状態を決め直す。
 * 却下済みの線は、同じ引用なら却下のまま、新しい引用なら unverified に戻る
 */
export function addEvidenceToEdge(
  repo: Repo,
  edge: EdgeRecord,
  evidence: EvidenceRecord,
  now: string,
): EdgeStatus {
  if (edge.objectId === null) throw new Error(`線 ${edge.id} の相手が決まっていません`);
  if (hasSameEvidence(repo, edge.id, evidence)) return edge.status;
  repo.insertEvidence({ ...evidence, edgeId: edge.id });
  const rejected = repo.isRejected(edge.subjectId, edge.objectId, evidence.quoteHash);
  const status = statusAfterNewEvidence(edge.status, rejected);
  if (status !== edge.status) repo.updateEdge(edge.id, { status, updatedAt: now });
  return status;
}

export type NewEdgeInput = {
  id: string;
  subjectId: string;
  objectId: string;
  polarity: Polarity;
  attribution: Attribution;
  now: string;
};

/** 確定した線を探し、なければ作る。新しく作った線の状態は、根拠を足すまで決まらないので unverified にしておく */
export function findOrCreateEdge(
  repo: Repo,
  input: NewEdgeInput,
): { edge: EdgeRecord; created: boolean } {
  const existing = repo.findEdge(
    input.subjectId,
    input.objectId,
    input.polarity,
    input.attribution,
  );
  if (existing) return { edge: existing, created: false };
  const edge: EdgeRecord = {
    id: input.id,
    subjectId: input.subjectId,
    objectId: input.objectId,
    polarity: input.polarity,
    attribution: input.attribution,
    status: "unverified",
    origin: "llm",
    createdAt: input.now,
    updatedAt: input.now,
  };
  repo.insertEdge(edge);
  return { edge, created: true };
}

/**
 * 新しく作った線に最初の根拠を足す。根拠のどれもが却下済みの引用なら、線も却下のままにする
 * （統合や名寄せ待ちの確定で、却下した線と同じ引用が別の線として戻ってこないように）
 */
export function settleNewEdgeStatus(repo: Repo, edge: EdgeRecord, now: string): EdgeStatus {
  if (edge.objectId === null) return edge.status;
  const objectId = edge.objectId;
  const evidence = repo.listEvidence(edge.id);
  const allRejected =
    evidence.length > 0 &&
    evidence.every((e) => repo.isRejected(edge.subjectId, objectId, e.quoteHash));
  const status: EdgeStatus = allRejected ? "rejected" : "unverified";
  if (status !== edge.status) repo.updateEdge(edge.id, { status, updatedAt: now });
  return status;
}
