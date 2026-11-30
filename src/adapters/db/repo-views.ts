// 画面と API のための読み書き（起点の一覧、作品の作り手と「気になる」、根拠1件、ジョブの期間、設定）
import { and, asc, desc, eq, gte, isNotNull, isNull, lt } from "drizzle-orm";
import type { JobRepo } from "../../app/ports/jobs.ts";
import type { EdgeRepo, EntityRepo, WorkRepo } from "../../app/ports/repo.ts";
import type { SettingRepo } from "../../app/ports/settings.ts";
import type { Db } from "./open.ts";
import { entity, evidence, job, setting, workCreator, workMark } from "./schema.ts";

type ViewRepo = Pick<EntityRepo, "listSeeds"> &
  Pick<
    WorkRepo,
    "listWorkCreators" | "listEvidenceByWork" | "getWorkMark" | "setWorkMark" | "listMarkedWorks"
  > &
  Pick<EdgeRepo, "getEvidence"> &
  Pick<JobRepo, "listJobsCreatedBetween"> &
  SettingRepo;

export function viewRepo(db: Db): ViewRepo {
  return {
    listSeeds() {
      return db
        .select({
          id: entity.id,
          kind: entity.kind,
          wikidataQid: entity.wikidataQid,
          displayName: entity.displayName,
          description: entity.description,
          seedAt: entity.seedAt,
          redirectTo: entity.redirectTo,
          createdAt: entity.createdAt,
        })
        .from(entity)
        .where(and(isNotNull(entity.seedAt), isNull(entity.redirectTo)))
        .orderBy(asc(entity.seedAt), asc(entity.id))
        .all();
    },
    listWorkCreators(workId) {
      return db
        .select({ entityId: workCreator.entityId, role: workCreator.role })
        .from(workCreator)
        .where(eq(workCreator.workId, workId))
        .orderBy(workCreator.entityId, workCreator.role)
        .all();
    },
    listEvidenceByWork(workId) {
      return db
        .select()
        .from(evidence)
        .where(eq(evidence.workId, workId))
        .orderBy(evidence.id)
        .all();
    },
    getWorkMark(workId) {
      return db.select().from(workMark).where(eq(workMark.workId, workId)).get()?.createdAt ?? null;
    },
    setWorkMark(workId, markedAt) {
      if (markedAt === null) {
        db.delete(workMark).where(eq(workMark.workId, workId)).run();
        return;
      }
      db.insert(workMark).values({ workId, createdAt: markedAt }).onConflictDoNothing().run();
    },
    listMarkedWorks() {
      return db
        .select({ workId: workMark.workId, markedAt: workMark.createdAt })
        .from(workMark)
        .orderBy(desc(workMark.createdAt), desc(workMark.workId))
        .all();
    },
    getEvidence(id) {
      return db.select().from(evidence).where(eq(evidence.id, id)).get() ?? null;
    },
    listJobsCreatedBetween(fromIso, toIso) {
      return db
        .select()
        .from(job)
        .where(and(gte(job.createdAt, fromIso), lt(job.createdAt, toIso)))
        .orderBy(job.createdAt, job.id)
        .all();
    },
    getSetting(key) {
      return db.select().from(setting).where(eq(setting.key, key)).get()?.valueJson ?? null;
    },
    setSetting(key, valueJson, updatedAt) {
      db.insert(setting)
        .values({ key, valueJson, updatedAt })
        .onConflictDoUpdate({ target: setting.key, set: { valueJson, updatedAt } })
        .run();
    },
  };
}
