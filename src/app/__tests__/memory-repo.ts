// Repo ポートのメモリ上のフェイク（app と cli のテスト用。app は SQLite を使えないため。R2）。
// SQLite の実装（src/adapters/db/）と同じ振る舞いになるように書く。重なりのクエリの正は repo-queries.ts
import { nameKey } from "../../domain/name-key.ts";
import type { CostRecord, ExtractionRunRecord, JobRecord } from "../ports/jobs.ts";
import type {
  AliasInput,
  EdgeRecord,
  EntityRecord,
  EvidenceRecord,
  RejectionKey,
  Repo,
  SourceDocRecord,
  WorkCreatorInput,
  WorkRecord,
} from "../ports/repo.ts";

type State = {
  entities: EntityRecord[];
  aliases: (AliasInput & { entityId: string })[];
  works: WorkRecord[];
  workCreators: (WorkCreatorInput & { workId: string })[];
  sourceDocs: SourceDocRecord[];
  edges: EdgeRecord[];
  evidence: EvidenceRecord[];
  rejections: RejectionKey[];
  jobs: JobRecord[];
  costs: CostRecord[];
  runs: ExtractionRunRecord[];
};

const empty = (): State => ({
  entities: [],
  aliases: [],
  works: [],
  workCreators: [],
  sourceDocs: [],
  edges: [],
  evidence: [],
  rejections: [],
  jobs: [],
  costs: [],
  runs: [],
});

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const latest = <T>(rows: T[], key: (r: T) => string): T | null =>
  [...rows].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0))[0] ?? null;

export type MemoryRepo = Repo & { state: () => State };

export function memoryRepo(): MemoryRepo {
  let s = empty();
  const entity = (id: string) => s.entities.find((e) => e.id === id) ?? null;
  const canonical = (id: string): string => {
    const e = entity(id);
    return e?.redirectTo ? canonical(e.redirectTo) : id;
  };
  const patch = <T extends { id: string }>(rows: T[], id: string, p: Partial<NoInfer<T>>) => {
    const i = rows.findIndex((r) => r.id === id);
    if (i >= 0) rows[i] = { ...(rows[i] as T), ...p };
  };

  return {
    state: () => s,
    transaction(fn) {
      const snapshot = structuredClone(s);
      try {
        return fn();
      } catch (e) {
        s = snapshot;
        throw e;
      }
    },

    getEntity: entity,
    findEntityByQid: (qid) => s.entities.find((e) => e.wikidataQid === qid) ?? null,
    findEntityIdsByAliasKey(key) {
      const ids = s.aliases
        .filter((a) => nameKey(a.name) === key)
        .map((a) => canonical(a.entityId));
      return [...new Set(ids)];
    },
    insertEntity(record, aliases) {
      if (record.wikidataQid && s.entities.some((e) => e.wikidataQid === record.wikidataQid)) {
        throw new Error("UNIQUE constraint failed: entity.wikidata_qid");
      }
      s.entities.push({ ...record });
      this.addAliases(record.id, aliases);
    },
    addAliases(entityId, aliases) {
      for (const a of aliases) {
        const dup = s.aliases.some(
          (x) => x.entityId === entityId && x.name === a.name && x.lang === a.lang,
        );
        if (!dup) s.aliases.push({ entityId, name: a.name, lang: a.lang });
      }
    },
    listAliases: (entityId) =>
      s.aliases.filter((a) => a.entityId === entityId).map(({ name, lang }) => ({ name, lang })),
    setSeedAt: (entityId, seedAt) => patch(s.entities, entityId, { seedAt }),

    getWork: (id) => s.works.find((w) => w.id === id) ?? null,
    findWorkByQid: (qid) => s.works.find((w) => w.wikidataQid === qid) ?? null,
    listWorksByCreator(entityId) {
      const ids = new Set(
        s.workCreators.filter((c) => c.entityId === entityId).map((c) => c.workId),
      );
      return s.works.filter((w) => ids.has(w.id)).sort(byId);
    },
    insertWork: (record) => void s.works.push({ ...record }),
    addWorkCreators(workId, creators) {
      for (const c of creators) {
        const dup = s.workCreators.some(
          (x) => x.workId === workId && x.entityId === c.entityId && x.role === c.role,
        );
        if (!dup) s.workCreators.push({ workId, ...c });
      }
    },

    insertSourceDoc: (doc) => void s.sourceDocs.push({ ...doc }),
    getSourceDoc: (id) => s.sourceDocs.find((d) => d.id === id) ?? null,
    findLatestSourceDocByUrl: (url) =>
      latest(
        s.sourceDocs.filter((d) => d.url === url),
        (d) => `${d.fetchedAt}|${d.id}`,
      ),
    findSourceDocByContent: (hash, url) =>
      s.sourceDocs.filter((d) => d.contentHash === hash && d.url === url).sort(byId)[0] ?? null,

    getEdge: (id) => s.edges.find((e) => e.id === id) ?? null,
    findEdge: (subjectId, objectId, polarity, attribution) =>
      s.edges.find(
        (e) =>
          e.subjectId === subjectId &&
          e.objectId === objectId &&
          e.polarity === polarity &&
          e.attribution === attribution,
      ) ?? null,
    listPendingEdges: (subjectId) =>
      s.edges
        .filter(
          (e) =>
            e.status === "pending_resolution" &&
            e.objectId === null &&
            (subjectId === undefined || e.subjectId === subjectId),
        )
        .sort((a, b) => (a.createdAt + a.id < b.createdAt + b.id ? -1 : 1)),
    insertEdge(record) {
      if (
        record.objectId !== null &&
        this.findEdge(record.subjectId, record.objectId, record.polarity, record.attribution)
      ) {
        throw new Error("UNIQUE constraint failed: edge_key_unique");
      }
      s.edges.push({ ...record });
    },
    updateEdge: (id, p) => patch(s.edges, id, p),
    deleteEdge(id) {
      s.edges = s.edges.filter((e) => e.id !== id);
    },
    listEvidence: (edgeId) => s.evidence.filter((e) => e.edgeId === edgeId).sort(byId),
    insertEvidence(record) {
      const dup = s.evidence.some(
        (e) =>
          e.edgeId === record.edgeId &&
          e.sourceDocId === record.sourceDocId &&
          e.quoteHash === record.quoteHash,
      );
      if (dup) throw new Error("UNIQUE constraint failed: evidence_source_quote_unique");
      s.evidence.push({ ...record });
    },
    setEvidenceWork: (evidenceId, workId) => patch(s.evidence, evidenceId, { workId }),
    deleteEvidence(evidenceId) {
      s.evidence = s.evidence.filter((e) => e.id !== evidenceId);
    },
    isRejected: (subjectId, objectId, quoteHash) =>
      s.rejections.some(
        (r) => r.subjectId === subjectId && r.objectId === objectId && r.quoteHash === quoteHash,
      ),
    addRejectionKeys(keys) {
      for (const k of keys) {
        if (!this.isRejected(k.subjectId, k.objectId, k.quoteHash)) s.rejections.push({ ...k });
      }
    },

    listCountedEdges(filter) {
      return s.edges
        .filter((e) => {
          const seed = entity(e.subjectId);
          const creator = e.objectId === null ? null : entity(e.objectId);
          return (
            seed?.seedAt != null &&
            seed.redirectTo === null &&
            creator !== null &&
            creator.redirectTo === null &&
            (filter.statuses as readonly string[]).includes(e.status) &&
            filter.polarities.includes(e.polarity)
          );
        })
        .sort(byId)
        .map((e) => {
          const seed = entity(e.subjectId) as EntityRecord;
          const creator = entity(e.objectId as string) as EntityRecord;
          return {
            edgeId: e.id,
            seedId: seed.id,
            seedName: seed.displayName,
            creatorId: creator.id,
            creatorName: creator.displayName,
            status: e.status === "approved" ? "approved" : "unverified",
            polarity: e.polarity,
            evidenceCount: s.evidence.filter((v) => v.edgeId === e.id).length,
          };
        });
    },
    listEvidenceViews(edgeIds) {
      return s.evidence
        .filter((v) => edgeIds.includes(v.edgeId))
        .sort((a, b) => (a.edgeId + a.id < b.edgeId + b.id ? -1 : 1))
        .map((v) => {
          const e = s.edges.find((x) => x.id === v.edgeId) as EdgeRecord;
          const doc = s.sourceDocs.find((d) => d.id === v.sourceDocId) as SourceDocRecord;
          const work = v.workId === null ? null : s.works.find((w) => w.id === v.workId);
          return {
            evidenceId: v.id,
            edgeId: v.edgeId,
            quote: v.quote,
            match: v.match,
            spanStart: v.spanStart,
            spanEnd: v.spanEnd,
            startSec: v.startSec,
            attribution: e.attribution,
            sourceDocId: v.sourceDocId,
            sourceUrl: doc.url,
            sourceTitle: doc.title,
            workId: v.workId,
            workTitle: work?.title ?? v.workTitleRaw,
          };
        });
    },

    insertJob: (job) => void s.jobs.push({ ...job }),
    getJob: (id) => s.jobs.find((j) => j.id === id) ?? null,
    updateJob: (id, p) => patch(s.jobs, id, p),
    nextQueuedJob: () =>
      s.jobs
        .filter((j) => j.state === "queued")
        .sort((a, b) => (a.createdAt + a.id < b.createdAt + b.id ? -1 : 1))[0] ?? null,
    listJobsByState: (state) => s.jobs.filter((j) => j.state === state),

    insertCost: (cost) => void s.costs.push({ ...cost }),
    sumCosts: (state, fromIso, toIso) =>
      s.costs
        .filter((c) => c.state === state && c.createdAt >= fromIso && c.createdAt < toIso)
        .reduce((n, c) => n + c.usd, 0),
    listCostsByJob: (jobId) => s.costs.filter((c) => c.jobId === jobId),

    insertRun: (run) => void s.runs.push({ ...run }),
    findRun(contentHash, model, promptVersion) {
      const docs = new Set(
        s.sourceDocs.filter((d) => d.contentHash === contentHash).map((d) => d.id),
      );
      return latest(
        s.runs.filter(
          (r) => docs.has(r.sourceDocId) && r.model === model && r.promptVersion === promptVersion,
        ),
        (r) => `${r.createdAt}|${r.id}`,
      );
    },
  };
}
