// 線と根拠の詳細と、根拠の作品の確定（docs/spec/api.md の GET・PATCH /api/edges/:id、PATCH /api/evidence/:id）
import type { EdgeOrigin, EdgeStatus } from "../../domain/edge.ts";
import { contextAround } from "../../domain/evidence-view.ts";
import { creatorRolesFor } from "../../domain/resolution.ts";
import type { Attribution, Polarity } from "../../domain/statement.ts";
import { conflict, notFound, upstream } from "../errors.ts";
import type { TextStore } from "../ports/jobs.ts";
import type { WorkRecord } from "../ports/repo.ts";
import type { ResolutionDeps } from "./resolve-entity.ts";
import { type EntitySummary, type EvidenceItem, summaryOf, toEvidenceItem } from "./views.ts";

export type EvidenceDetail = EvidenceItem & {
  spanStart: number;
  spanEnd: number;
  /** 本文のキャッシュから切り出した前後の文脈。本文が読めなければ空 */
  contextBefore: string;
  contextAfter: string;
  translation: string | null;
  /** LLM が返した作品名（作品が決まっても残す） */
  workTitleRaw: string | null;
  fetchedAt: string | null;
};

export type EdgeDetail = {
  id: string;
  subject: EntitySummary;
  /** 名寄せ待ちの間は null */
  object: EntitySummary | null;
  /** LLM が返した相手の名前（最初の根拠のもの） */
  objectNameRaw: string | null;
  polarity: Polarity;
  attribution: Attribution;
  status: EdgeStatus;
  origin: EdgeOrigin;
  evidence: EvidenceDetail[];
};

export type EdgeDetailDeps = Pick<ResolutionDeps, "repo"> & { texts: TextStore };

export function edgeDetail(deps: EdgeDetailDeps, edgeId: string): EdgeDetail {
  const { repo } = deps;
  const edge = repo.getEdge(edgeId);
  if (!edge) throw notFound(`線 ${edgeId} がありません`);
  const records = repo.listEvidence(edgeId);
  const bodies = new Map<string, string | null>();
  const bodyOf = (docId: string, path: string) => {
    if (!bodies.has(docId)) bodies.set(docId, deps.texts.read(path));
    return bodies.get(docId) ?? null;
  };
  const evidence = repo.listEvidenceViews([edgeId]).map((view): EvidenceDetail => {
    const record = records.find((r) => r.id === view.evidenceId);
    const doc = repo.getSourceDoc(view.sourceDocId);
    const body = doc ? bodyOf(doc.id, doc.textPath) : null;
    const context = body
      ? contextAround(body, view.spanStart, view.spanEnd)
      : { before: "", after: "" };
    return {
      ...toEvidenceItem(view),
      spanStart: view.spanStart,
      spanEnd: view.spanEnd,
      contextBefore: context.before,
      contextAfter: context.after,
      translation: record?.translation ?? null,
      workTitleRaw: record?.workTitleRaw ?? null,
      fetchedAt: doc?.fetchedAt ?? null,
    };
  });
  return {
    id: edge.id,
    subject: summaryOf(repo, edge.subjectId),
    object: edge.objectId === null ? null : summaryOf(repo, edge.objectId),
    objectNameRaw: records[0]?.objectNameRaw ?? null,
    polarity: edge.polarity,
    attribution: edge.attribution,
    status: edge.status,
    origin: edge.origin,
    evidence,
  };
}

export type AssignWorkInput = { workId: string } | { wikidataQid: string };

/**
 * 根拠の作品を本人が確定する（S5）。Wikidata の作品は、線の相手がその作品の作り手のときだけ選べる
 * （作品名だけでは決めない。ADR 0023）。戻り値は根拠の線の ID
 */
export async function assignEvidenceWork(
  deps: ResolutionDeps,
  evidenceId: string,
  input: AssignWorkInput,
): Promise<string> {
  const { repo } = deps;
  const evidence = repo.getEvidence(evidenceId);
  if (!evidence) throw notFound(`根拠 ${evidenceId} がありません`);
  const edge = repo.getEdge(evidence.edgeId);
  if (!edge) throw notFound(`線 ${evidence.edgeId} がありません`);
  if (edge.objectId === null) {
    throw conflict(`線 ${edge.id} は名寄せ待ちです。先に相手を確定してください`);
  }

  if ("workId" in input) {
    if (!repo.getWork(input.workId)) throw notFound(`作品 ${input.workId} がありません`);
    repo.transaction(() => repo.setEvidenceWork(evidenceId, input.workId));
    return edge.id;
  }

  const creator = summaryOf(repo, edge.objectId);
  if (creator.wikidataQid === null) {
    throw conflict(`${creator.displayName} には QID がないので、Wikidata の作品を選べません`);
  }
  const creatorQid = creator.wikidataQid;
  const [found] = await upstream("Wikidata", () => deps.wikidata.getEntities([input.wikidataQid]));
  if (!found) throw notFound(`Wikidata に ${input.wikidataQid} がありません`);
  const roles = creatorRolesFor(found, creatorQid);
  if (roles.length === 0) {
    throw conflict(`${input.wikidataQid} の作り手に ${creator.displayName} が見つかりません`);
  }
  repo.transaction(() => {
    const existing = repo.findWorkByQid(found.qid);
    const work: WorkRecord = existing ?? {
      id: deps.ids.newId("work"),
      title: found.labels.ja ?? found.labels.en ?? found.qid,
      wikidataQid: found.qid,
      createdAt: deps.clock.now().toISOString(),
    };
    if (!existing) repo.insertWork(work);
    repo.addWorkCreators(
      work.id,
      roles.map((role) => ({ entityId: creator.id, role })),
    );
    repo.setEvidenceWork(evidenceId, work.id);
  });
  return edge.id;
}
