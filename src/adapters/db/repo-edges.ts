// 線・根拠・却下の記録の repo（EdgeRepo の実装）
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { EdgeRecord, EdgeRepo, EvidenceRecord } from "../../app/ports/repo.ts";
import type { Db } from "./open.ts";
import { edge, evidence, rejectionKey } from "./schema.ts";

export function edgeRepo(db: Db): Omit<EdgeRepo, "getEvidence"> {
  return {
    getEdge(id): EdgeRecord | null {
      return db.select().from(edge).where(eq(edge.id, id)).get() ?? null;
    },
    findEdge(subjectId, objectId, polarity, attribution) {
      return (
        db
          .select()
          .from(edge)
          .where(
            and(
              eq(edge.subjectId, subjectId),
              eq(edge.objectId, objectId),
              eq(edge.polarity, polarity),
              eq(edge.attribution, attribution),
              isNotNull(edge.objectId),
            ),
          )
          .get() ?? null
      );
    },
    listPendingEdges(subjectId) {
      return db
        .select()
        .from(edge)
        .where(
          and(
            eq(edge.status, "pending_resolution"),
            isNull(edge.objectId),
            subjectId === undefined ? undefined : eq(edge.subjectId, subjectId),
          ),
        )
        .orderBy(edge.createdAt, edge.id)
        .all();
    },
    insertEdge(record) {
      db.insert(edge).values(record).run();
    },
    updateEdge(id, patch) {
      db.update(edge).set(patch).where(eq(edge.id, id)).run();
    },
    deleteEdge(id) {
      db.delete(edge).where(eq(edge.id, id)).run();
    },
    listEvidence(edgeId): EvidenceRecord[] {
      return db
        .select()
        .from(evidence)
        .where(eq(evidence.edgeId, edgeId))
        .orderBy(evidence.id)
        .all();
    },
    insertEvidence(record) {
      db.insert(evidence).values(record).run();
    },
    setEvidenceWork(evidenceId, workId) {
      db.update(evidence).set({ workId }).where(eq(evidence.id, evidenceId)).run();
    },
    deleteEvidence(evidenceId) {
      db.delete(evidence).where(eq(evidence.id, evidenceId)).run();
    },
    isRejected(subjectId, objectId, quoteHash) {
      const row = db
        .select({ quoteHash: rejectionKey.quoteHash })
        .from(rejectionKey)
        .where(
          and(
            eq(rejectionKey.subjectId, subjectId),
            eq(rejectionKey.objectId, objectId),
            eq(rejectionKey.quoteHash, quoteHash),
          ),
        )
        .get();
      return row !== undefined;
    },
    addRejectionKeys(keys) {
      if (keys.length === 0) return;
      db.insert(rejectionKey)
        .values([...keys])
        .onConflictDoNothing()
        .run();
    },
  };
}
