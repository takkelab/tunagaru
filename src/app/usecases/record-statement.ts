// 照合を通った「好き」1件を、名寄せして線と根拠として保存する（docs/spec/data.md#名寄せ、#却下の維持）。
// 外部の呼び出し（Wikidata）を先に済ませ、書き込みは1トランザクションで行う
import { nameKey } from "../../domain/name-key.ts";
import type { EdgeRecord, EvidenceRecord } from "../ports/repo.ts";
import {
  addEvidenceToEdge,
  findOrCreateEdge,
  hasSameEvidence,
  settleNewEdgeStatus,
} from "./edges.ts";
import type { LocatedStatement } from "./extract.ts";
import { type EntityCandidate, type ResolutionDeps, resolveEntityName } from "./resolve-entity.ts";
import { resolveWork } from "./resolve-work.ts";

export type RecordInput = {
  /** 調べた起点（好きと言った側）。LLM の subject_name ではなく、調査の対象を使う */
  subjectId: string;
  sourceDocId: string;
  statement: LocatedStatement;
  /** 本文の言語。名寄せで登録する別名の言語に使う */
  lang: string;
};

export type RecordOutcome =
  | {
      kind: "recorded";
      edgeId: string;
      status: EdgeRecord["status"];
      objectId: string;
      workId: string | null;
      /** 同じ出典の同じ引用がすでにあり、根拠を足さなかった */
      duplicate: boolean;
    }
  | { kind: "pending"; edgeId: string; candidates: EntityCandidate[]; duplicate: boolean }
  /** 相手が本人自身だった（自分を好き、は線にしない） */
  | { kind: "skipped_self" };

function evidenceOf(input: RecordInput, id: string, workId: string | null): EvidenceRecord {
  const { statement } = input;
  return {
    id,
    edgeId: "",
    sourceDocId: input.sourceDocId,
    spanStart: statement.evidence.spanStart,
    spanEnd: statement.evidence.spanEnd,
    quote: statement.evidence.text,
    quoteHash: statement.evidence.quoteHash,
    match: statement.evidence.match,
    startSec: null,
    workId,
    workTitleRaw: statement.work_title,
    translation: statement.translation,
    objectNameRaw: statement.object_name,
  };
}

export async function recordStatement(
  deps: ResolutionDeps,
  input: RecordInput,
): Promise<RecordOutcome> {
  const { statement } = input;
  const resolution = await resolveEntityName(deps, statement.object_name, input.lang);

  if (resolution.kind === "pending") {
    const now = deps.clock.now().toISOString();
    return deps.repo.transaction(() => {
      const evidence = evidenceOf(input, deps.ids.newId("evidence"), null);
      const edge = findOrCreatePendingEdge(deps, input, now);
      const duplicate = hasSameEvidence(deps.repo, edge.id, evidence);
      if (!duplicate) deps.repo.insertEvidence({ ...evidence, edgeId: edge.id });
      return { kind: "pending", edgeId: edge.id, candidates: resolution.candidates, duplicate };
    });
  }

  const objectId = resolution.entityId;
  if (objectId === input.subjectId) return { kind: "skipped_self" };
  const work =
    statement.work_title === null ? null : await resolveWork(deps, objectId, statement.work_title);
  const workId = work?.kind === "resolved" ? work.workId : null;

  const now = deps.clock.now().toISOString();
  return deps.repo.transaction(() => {
    const evidence = evidenceOf(input, deps.ids.newId("evidence"), workId);
    const { edge, created } = findOrCreateEdge(deps.repo, {
      id: deps.ids.newId("edge"),
      subjectId: input.subjectId,
      objectId,
      polarity: statement.polarity,
      attribution: statement.attribution,
      now,
    });
    const duplicate = !created && hasSameEvidence(deps.repo, edge.id, evidence);
    let status = edge.status;
    if (created) {
      deps.repo.insertEvidence({ ...evidence, edgeId: edge.id });
      status = settleNewEdgeStatus(deps.repo, edge, now);
    } else {
      status = addEvidenceToEdge(deps.repo, edge, evidence, now);
    }
    return { kind: "recorded", edgeId: edge.id, status, objectId, workId, duplicate };
  });
}

/** 同じ起点・極性・発言者で、同じ名前（正規化後）を相手にした名寄せ待ちの線があれば、それに根拠をまとめる */
function findOrCreatePendingEdge(
  deps: ResolutionDeps,
  input: RecordInput,
  now: string,
): EdgeRecord {
  const { statement } = input;
  const key = nameKey(statement.object_name);
  const existing = deps.repo
    .listPendingEdges(input.subjectId)
    .find(
      (e) =>
        e.polarity === statement.polarity &&
        e.attribution === statement.attribution &&
        deps.repo.listEvidence(e.id).some((ev) => nameKey(ev.objectNameRaw) === key),
    );
  if (existing) return existing;
  const edge: EdgeRecord = {
    id: deps.ids.newId("edge"),
    subjectId: input.subjectId,
    objectId: null,
    polarity: statement.polarity,
    attribution: statement.attribution,
    status: "pending_resolution",
    origin: "llm",
    createdAt: now,
    updatedAt: now,
  };
  deps.repo.insertEdge(edge);
  return edge;
}
