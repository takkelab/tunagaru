// DB のテーブル（docs/spec/data.md#テーブル）。変えたら `pnpm db:generate` でマイグレーションを作る。
// 列挙値は domain の定数から CHECK 制約にする（列挙値の正は domain に1つだけ置く）。
import { type SQL, sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { CREATOR_ROLES } from "../../domain/creator-role.ts";
import { EDGE_ORIGINS, EDGE_STATUSES, QUOTE_MATCHES } from "../../domain/edge.ts";
import { ENTITY_KINDS } from "../../domain/entity.ts";
import { COST_KINDS, COST_STATES, JOB_STATES } from "../../domain/job.ts";
import { FOUND_BY, SOURCE_DOC_KINDS } from "../../domain/source-doc.ts";
import { ATTRIBUTIONS, POLARITIES } from "../../domain/statement.ts";

/** 列の値を、列挙値のどれかに限る CHECK 制約の式。値は定数なので、そのまま SQL に埋め込む */
function oneOf(column: AnySQLiteColumn, values: readonly string[]): SQL {
  return sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;
}

export const entity = sqliteTable(
  "entity",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ENTITY_KINDS }).notNull(),
    wikidataQid: text("wikidata_qid"),
    musicbrainzId: text("musicbrainz_id"),
    displayName: text("display_name").notNull(),
    description: text("description"),
    seedAt: text("seed_at"),
    redirectTo: text("redirect_to").references((): AnySQLiteColumn => entity.id),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("entity_wikidata_qid_unique").on(t.wikidataQid),
    check("entity_kind_check", oneOf(t.kind, ENTITY_KINDS)),
  ],
);

export const alias = sqliteTable(
  "alias",
  {
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    name: text("name").notNull(),
    /** domain の nameKey(name)。正規化後の名前で探すための列 */
    nameKey: text("name_key").notNull(),
    lang: text("lang").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.entityId, t.name, t.lang] }),
    index("alias_name_key_idx").on(t.nameKey),
  ],
);

export const membership = sqliteTable(
  "membership",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => entity.id),
    personId: text("person_id")
      .notNull()
      .references(() => entity.id),
    role: text("role"),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.personId] })],
);

export const work = sqliteTable(
  "work",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    wikidataQid: text("wikidata_qid"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("work_wikidata_qid_unique").on(t.wikidataQid)],
);

export const workCreator = sqliteTable(
  "work_creator",
  {
    workId: text("work_id")
      .notNull()
      .references(() => work.id),
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    role: text("role", { enum: CREATOR_ROLES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workId, t.entityId, t.role] }),
    index("work_creator_entity_idx").on(t.entityId),
    check("work_creator_role_check", oneOf(t.role, CREATOR_ROLES)),
  ],
);

export const workMark = sqliteTable("work_mark", {
  workId: text("work_id")
    .primaryKey()
    .references(() => work.id),
  createdAt: text("created_at").notNull(),
});

/** 設定（S8）。値は JSON で持ち、ない項目は既定値を使う */
export const setting = sqliteTable("setting", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const sourceDoc = sqliteTable(
  "source_doc",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: SOURCE_DOC_KINDS }).notNull(),
    url: text("url"),
    videoId: text("video_id"),
    foundBy: text("found_by", { enum: FOUND_BY }).notNull(),
    title: text("title"),
    lang: text("lang").notNull(),
    contentHash: text("content_hash").notNull(),
    textPath: text("text_path").notNull(),
    timelinePath: text("timeline_path"),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [
    index("source_doc_url_idx").on(t.url),
    index("source_doc_content_hash_idx").on(t.contentHash),
    check("source_doc_kind_check", oneOf(t.kind, SOURCE_DOC_KINDS)),
    check("source_doc_found_by_check", oneOf(t.foundBy, FOUND_BY)),
  ],
);

export const edge = sqliteTable(
  "edge",
  {
    id: text("id").primaryKey(),
    subjectId: text("subject_id")
      .notNull()
      .references(() => entity.id),
    /** 名寄せ待ち（pending_resolution）の間だけ null */
    objectId: text("object_id").references(() => entity.id),
    polarity: text("polarity", { enum: POLARITIES }).notNull(),
    attribution: text("attribution", { enum: ATTRIBUTIONS }).notNull(),
    status: text("status", { enum: EDGE_STATUSES }).notNull(),
    origin: text("origin", { enum: EDGE_ORIGINS }).notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    // 確定した線は、主体・相手・極性・発言者で1本（object_id が null の線は SQLite では重複してよい）
    uniqueIndex("edge_key_unique").on(t.subjectId, t.objectId, t.polarity, t.attribution),
    index("edge_object_idx").on(t.objectId),
    check("edge_polarity_check", oneOf(t.polarity, POLARITIES)),
    check("edge_attribution_check", oneOf(t.attribution, ATTRIBUTIONS)),
    check("edge_status_check", oneOf(t.status, EDGE_STATUSES)),
    check("edge_origin_check", oneOf(t.origin, EDGE_ORIGINS)),
    // 相手が null なのは名寄せ待ちのときだけ、名寄せ待ちなら相手は null
    check(
      "edge_pending_has_no_object",
      sql`(${t.status} = 'pending_resolution') = (${t.objectId} is null)`,
    ),
  ],
);

export const evidence = sqliteTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    edgeId: text("edge_id")
      .notNull()
      .references(() => edge.id),
    sourceDocId: text("source_doc_id")
      .notNull()
      .references(() => sourceDoc.id),
    spanStart: integer("span_start").notNull(),
    spanEnd: integer("span_end").notNull(),
    quote: text("quote").notNull(),
    quoteHash: text("quote_hash").notNull(),
    match: text("match", { enum: QUOTE_MATCHES }).notNull(),
    startSec: integer("start_sec"),
    workId: text("work_id").references(() => work.id),
    workTitleRaw: text("work_title_raw"),
    translation: text("translation"),
    objectNameRaw: text("object_name_raw").notNull(),
  },
  (t) => [
    uniqueIndex("evidence_source_quote_unique").on(t.edgeId, t.sourceDocId, t.quoteHash),
    check("evidence_match_check", oneOf(t.match, QUOTE_MATCHES)),
    check("evidence_span_check", sql`${t.spanStart} >= 0 and ${t.spanEnd} >= ${t.spanStart}`),
  ],
);

export const rejectionKey = sqliteTable(
  "rejection_key",
  {
    subjectId: text("subject_id")
      .notNull()
      .references(() => entity.id),
    objectId: text("object_id")
      .notNull()
      .references(() => entity.id),
    quoteHash: text("quote_hash").notNull(),
    reason: text("reason"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.subjectId, t.objectId, t.quoteHash] })],
);

export const extractionRun = sqliteTable(
  "extraction_run",
  {
    id: text("id").primaryKey(),
    sourceDocId: text("source_doc_id")
      .notNull()
      .references(() => sourceDoc.id),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cachedInputTokens: integer("cached_input_tokens").notNull(),
    costUsd: real("cost_usd").notNull(),
    droppedQuoteCount: integer("dropped_quote_count").notNull(),
    fuzzyMatchCount: integer("fuzzy_match_count").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("extraction_run_source_idx").on(t.sourceDocId, t.model, t.promptVersion)],
);

export const job = sqliteTable(
  "job",
  {
    id: text("id").primaryKey(),
    entityId: text("entity_id")
      .notNull()
      .references(() => entity.id),
    sourcesJson: text("sources_json").notNull(),
    state: text("state", { enum: JOB_STATES }).notNull(),
    estimateUsd: real("estimate_usd").notNull(),
    error: text("error"),
    /** 終わったジョブの結果（出典ごとの件数と、新しく生まれた重なり）の JSON。引用は入れない */
    resultJson: text("result_json"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [check("job_state_check", oneOf(t.state, JOB_STATES))],
);

export const costLedger = sqliteTable(
  "cost_ledger",
  {
    id: text("id").primaryKey(),
    jobId: text("job_id").references(() => job.id),
    runId: text("run_id").references(() => extractionRun.id),
    kind: text("kind", { enum: COST_KINDS }).notNull(),
    usd: real("usd").notNull(),
    state: text("state", { enum: COST_STATES }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    check("cost_ledger_kind_check", oneOf(t.kind, COST_KINDS)),
    check("cost_ledger_state_check", oneOf(t.state, COST_STATES)),
  ],
);
