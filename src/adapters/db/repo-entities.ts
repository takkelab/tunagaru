// 主体・作品・本文の repo（EntityRepo・WorkRepo・SourceDocRepo の実装）
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type {
  AliasInput,
  EntityRecord,
  EntityRepo,
  SourceDocRecord,
  SourceDocRepo,
  WorkCreatorInput,
  WorkRecord,
  WorkRepo,
} from "../../app/ports/repo.ts";
import { nameKey } from "../../domain/name-key.ts";
import type { Db } from "./open.ts";
import { alias, entity, sourceDoc, work, workCreator } from "./schema.ts";

type EntityRow = typeof entity.$inferSelect;

function toEntity(row: EntityRow): EntityRecord {
  return {
    id: row.id,
    kind: row.kind,
    wikidataQid: row.wikidataQid,
    displayName: row.displayName,
    description: row.description,
    seedAt: row.seedAt,
    redirectTo: row.redirectTo,
    createdAt: row.createdAt,
  };
}

function insertAliases(db: Db, entityId: string, aliases: readonly AliasInput[]): void {
  if (aliases.length === 0) return;
  db.insert(alias)
    .values(
      aliases.map((a) => ({ entityId, name: a.name, nameKey: nameKey(a.name), lang: a.lang })),
    )
    .onConflictDoNothing()
    .run();
}

export function entityRepo(db: Db): Omit<EntityRepo, "listSeeds"> {
  return {
    getEntity(id) {
      const row = db.select().from(entity).where(eq(entity.id, id)).get();
      return row ? toEntity(row) : null;
    },
    findEntityByQid(qid) {
      const row = db.select().from(entity).where(eq(entity.wikidataQid, qid)).get();
      return row ? toEntity(row) : null;
    },
    findEntityIdsByAliasKey(key) {
      return db
        .selectDistinct({ id: sql<string>`coalesce(${entity.redirectTo}, ${entity.id})` })
        .from(alias)
        .innerJoin(entity, eq(entity.id, alias.entityId))
        .where(eq(alias.nameKey, key))
        .orderBy(sql`1`)
        .all()
        .map((r) => r.id);
    },
    insertEntity(record, aliases) {
      db.insert(entity)
        .values({ ...record, musicbrainzId: null })
        .run();
      insertAliases(db, record.id, [{ name: record.displayName, lang: "und" }, ...aliases]);
    },
    addAliases(entityId, aliases) {
      insertAliases(db, entityId, aliases);
    },
    listAliases(entityId) {
      return db
        .select({ name: alias.name, lang: alias.lang })
        .from(alias)
        .where(eq(alias.entityId, entityId))
        .orderBy(alias.name, alias.lang)
        .all();
    },
    setSeedAt(entityId, seedAt) {
      db.update(entity).set({ seedAt }).where(eq(entity.id, entityId)).run();
    },
  };
}

export function workRepo(
  db: Db,
): Omit<
  WorkRepo,
  "listWorkCreators" | "listEvidenceByWork" | "getWorkMark" | "setWorkMark" | "listMarkedWorks"
> {
  return {
    getWork(id) {
      return db.select().from(work).where(eq(work.id, id)).get() ?? null;
    },
    findWorkByQid(qid) {
      return db.select().from(work).where(eq(work.wikidataQid, qid)).get() ?? null;
    },
    listWorksByCreator(entityId): WorkRecord[] {
      return db
        .selectDistinct({
          id: work.id,
          title: work.title,
          wikidataQid: work.wikidataQid,
          createdAt: work.createdAt,
        })
        .from(work)
        .innerJoin(workCreator, eq(workCreator.workId, work.id))
        .where(eq(workCreator.entityId, entityId))
        .orderBy(work.id)
        .all();
    },
    insertWork(record) {
      db.insert(work).values(record).run();
    },
    addWorkCreators(workId, creators: readonly WorkCreatorInput[]) {
      if (creators.length === 0) return;
      db.insert(workCreator)
        .values(creators.map((c) => ({ workId, entityId: c.entityId, role: c.role })))
        .onConflictDoNothing()
        .run();
    },
  };
}

export function sourceDocRepo(db: Db): SourceDocRepo {
  return {
    insertSourceDoc(doc: SourceDocRecord) {
      db.insert(sourceDoc).values(doc).run();
    },
    getSourceDoc(id) {
      return db.select().from(sourceDoc).where(eq(sourceDoc.id, id)).get() ?? null;
    },
    findLatestSourceDocByUrl(url) {
      return (
        db
          .select()
          .from(sourceDoc)
          .where(eq(sourceDoc.url, url))
          .orderBy(desc(sourceDoc.fetchedAt), desc(sourceDoc.id))
          .get() ?? null
      );
    },
    findSourceDocByContent(contentHash, url) {
      return (
        db
          .select()
          .from(sourceDoc)
          .where(
            and(
              eq(sourceDoc.contentHash, contentHash),
              url === null ? isNull(sourceDoc.url) : eq(sourceDoc.url, url),
            ),
          )
          .orderBy(sourceDoc.id)
          .get() ?? null
      );
    },
  };
}
