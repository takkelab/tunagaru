// 調査ジョブ・費用・抽出の記録の repo（JobRepo・CostRepo・ExtractionRunRepo の実装）
import { and, desc, eq, gte, lt, sum } from "drizzle-orm";
import type { CostRepo, ExtractionRunRepo, JobRepo } from "../../app/ports/jobs.ts";
import type { Db } from "./open.ts";
import { costLedger, extractionRun, job, sourceDoc } from "./schema.ts";

export function jobRepo(db: Db): Omit<JobRepo, "listJobsCreatedBetween"> {
  return {
    insertJob(record) {
      db.insert(job).values(record).run();
    },
    getJob(id) {
      return db.select().from(job).where(eq(job.id, id)).get() ?? null;
    },
    updateJob(id, patch) {
      db.update(job).set(patch).where(eq(job.id, id)).run();
    },
    nextQueuedJob() {
      return (
        db.select().from(job).where(eq(job.state, "queued")).orderBy(job.createdAt, job.id).get() ??
        null
      );
    },
    listJobsByState(state) {
      return db.select().from(job).where(eq(job.state, state)).orderBy(job.createdAt, job.id).all();
    },
  };
}

export function costRepo(db: Db): CostRepo {
  return {
    insertCost(record) {
      db.insert(costLedger).values(record).run();
    },
    sumCosts(state, fromIso, toIso) {
      const row = db
        .select({ total: sum(costLedger.usd) })
        .from(costLedger)
        .where(
          and(
            eq(costLedger.state, state),
            gte(costLedger.createdAt, fromIso),
            lt(costLedger.createdAt, toIso),
          ),
        )
        .get();
      return Number(row?.total ?? 0);
    },
    listCostsByJob(jobId) {
      return db
        .select()
        .from(costLedger)
        .where(eq(costLedger.jobId, jobId))
        .orderBy(costLedger.createdAt, costLedger.id)
        .all();
    },
  };
}

export function extractionRunRepo(db: Db): ExtractionRunRepo {
  return {
    insertRun(record) {
      db.insert(extractionRun).values(record).run();
    },
    findRun(contentHash, model, promptVersion) {
      const row = db
        .select({ run: extractionRun })
        .from(extractionRun)
        .innerJoin(sourceDoc, eq(sourceDoc.id, extractionRun.sourceDocId))
        .where(
          and(
            eq(sourceDoc.contentHash, contentHash),
            eq(extractionRun.model, model),
            eq(extractionRun.promptVersion, promptVersion),
          ),
        )
        .orderBy(desc(extractionRun.createdAt), desc(extractionRun.id))
        .get();
      return row?.run ?? null;
    },
  };
}
