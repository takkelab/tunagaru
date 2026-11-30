// API の共通の形（docs/spec/api.md#共通）。レスポンスは strictObject にし、余計な項目が増えたら契約テストで気づけるようにする
import { z } from "zod";
import { CREATOR_ROLES } from "../../domain/creator-role.ts";
import { EDGE_ORIGINS, EDGE_STATUSES, QUOTE_MATCHES } from "../../domain/edge.ts";
import { ENTITY_KINDS } from "../../domain/entity.ts";
import { ATTRIBUTIONS, POLARITIES } from "../../domain/statement.ts";

export const API_ERROR_CODES = [
  "validation",
  "forbidden",
  "not_found",
  "conflict",
  "budget_exceeded",
  "upstream_unavailable",
  "internal",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** エラーコードと HTTP の状態 */
export const ERROR_STATUS = {
  validation: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  budget_exceeded: 402,
  upstream_unavailable: 502,
  internal: 500,
} as const satisfies Record<ApiErrorCode, number>;

export const errorResponseSchema = z.strictObject({
  error: z.strictObject({ code: z.enum(API_ERROR_CODES), message: z.string() }),
});

export const qidSchema = z.string().regex(/^Q[1-9]\d*$/, "QID（Q と数字）の形にしてください");
export const entityKindSchema = z.enum(ENTITY_KINDS);
export const edgeStatusSchema = z.enum(EDGE_STATUSES);
export const countedStatusSchema = z.enum(["approved", "unverified"]);
export const polaritySchema = z.enum(POLARITIES);
export const attributionSchema = z.enum(ATTRIBUTIONS);
export const creatorRoleSchema = z.enum(CREATOR_ROLES);
export const nextCursorSchema = z.string().nullable();

export const linkSchema = z.strictObject({ label: z.string(), url: z.string() });

export const entitySummarySchema = z.strictObject({
  id: z.string(),
  kind: entityKindSchema,
  displayName: z.string(),
  wikidataQid: z.string().nullable(),
  description: z.string().nullable(),
  isSeed: z.boolean(),
});

export const entitySchema = entitySummarySchema.extend({
  seedAt: z.string().nullable(),
  aliases: z.array(z.strictObject({ name: z.string(), lang: z.string() })),
  memberOf: z.array(entitySummarySchema),
  members: z.array(entitySummarySchema),
  links: z.array(linkSchema),
  redirectedFrom: z.string().nullable(),
});

export const candidateSchema = z.strictObject({
  qid: z.string(),
  label: z.string(),
  description: z.string().nullable(),
});

export const workRefSchema = z.strictObject({ workId: z.string().nullable(), title: z.string() });

export const evidenceItemSchema = z.strictObject({
  evidenceId: z.string(),
  edgeId: z.string(),
  quote: z.string(),
  match: z.enum(QUOTE_MATCHES),
  attribution: attributionSchema,
  caution: z.boolean(),
  startSec: z.number().nullable(),
  sourceDocId: z.string(),
  sourceUrl: z.string().nullable(),
  sourceTitle: z.string().nullable(),
  work: workRefSchema.nullable(),
});

export const evidenceDetailSchema = evidenceItemSchema.extend({
  spanStart: z.number().int(),
  spanEnd: z.number().int(),
  contextBefore: z.string(),
  contextAfter: z.string(),
  translation: z.string().nullable(),
  workTitleRaw: z.string().nullable(),
  fetchedAt: z.string().nullable(),
});

export const edgeDetailSchema = z.strictObject({
  id: z.string(),
  subject: entitySummarySchema,
  object: entitySummarySchema.nullable(),
  objectNameRaw: z.string().nullable(),
  polarity: polaritySchema,
  attribution: attributionSchema,
  status: edgeStatusSchema,
  origin: z.enum(EDGE_ORIGINS),
  evidence: z.array(evidenceDetailSchema),
});

export const workSchema = z.strictObject({
  id: z.string(),
  title: z.string(),
  wikidataQid: z.string().nullable(),
  creators: z.array(z.strictObject({ entity: entitySummarySchema, role: creatorRoleSchema })),
  seeds: z.array(entitySummarySchema),
  links: z.array(linkSchema),
  curious: z.boolean(),
  curiousAt: z.string().nullable(),
});
