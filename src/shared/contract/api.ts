// エンドポイントごとのリクエストとレスポンスの形（docs/spec/api.md#エンドポイント）
import { z } from "zod";
import { JOB_STATES } from "../../domain/job.ts";
import {
  attributionSchema,
  candidateSchema,
  countedStatusSchema,
  edgeDetailSchema,
  entityKindSchema,
  entitySchema,
  entitySummarySchema,
  evidenceItemSchema,
  nextCursorSchema,
  polaritySchema,
  qidSchema,
  workRefSchema,
  workSchema,
} from "./api-common.ts";

/** app の JOB_STAGES と同じ（contract は app を import できない。ずれは server の型で検出する） */
const JOB_STAGES = ["fetch", "extract", "resolve"] as const;

/** 貼り付けの本文の上限（文字数）。長い本文は事前フィルタにかかる */
export const MAX_PASTE_CHARS = 200_000;
const name = z.string().trim().min(1).max(200);
const httpUrl = z.url({ protocol: /^https?$/ });

export const healthResponseSchema = z.strictObject({ ok: z.literal(true) });

export const searchResponseSchema = z.strictObject({
  local: z.array(entitySummarySchema),
  wikidata: z.array(candidateSchema),
});

export const createEntityBodySchema = z.union([
  z.strictObject({ wikidataQid: qidSchema }),
  z.strictObject({ displayName: name, kind: entityKindSchema }),
]);

export const seedsResponseSchema = z.strictObject({
  seeds: z.array(
    z.strictObject({
      entity: entitySummarySchema,
      likeCount: z.number().int(),
      sourceCount: z.number().int(),
      investigating: z.boolean(),
    }),
  ),
});

export const overlapCardSchema = z.strictObject({
  creator: entitySummarySchema,
  seedCount: z.number().int(),
  approvedSeedCount: z.number().int(),
  evidenceCount: z.number().int(),
  rows: z.array(
    z.strictObject({
      seed: entitySummarySchema,
      edgeId: z.string(),
      status: countedStatusSchema,
      works: z.array(workRefSchema),
      snippet: z.string(),
      sourceUrl: z.string().nullable(),
      sourceTitle: z.string().nullable(),
      startSec: z.number().nullable(),
      caution: z.boolean(),
      evidenceCount: z.number().int(),
    }),
  ),
  entryWorks: z.array(z.strictObject({ wikidataQid: z.string(), title: z.string() })),
});

export const overlapsResponseSchema = z.strictObject({
  overlaps: z.array(overlapCardSchema),
  nextCursor: nextCursorSchema,
  totalCount: z.number().int(),
});

export const shelfResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      creator: entitySummarySchema,
      edgeIds: z.array(z.string()),
      status: countedStatusSchema,
      overlapSeedCount: z.number().int(),
      otherSeeds: z.array(entitySummarySchema),
      evidence: z.array(evidenceItemSchema),
    }),
  ),
  sources: z.array(
    z.strictObject({
      sourceDocId: z.string(),
      title: z.string().nullable(),
      url: z.string().nullable(),
      fetchedAt: z.string(),
      likeCount: z.number().int(),
    }),
  ),
  nextCursor: nextCursorSchema,
});

export const patchEdgeBodySchema = z.strictObject({
  status: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(200).optional(),
});

export const patchEvidenceBodySchema = z.union([
  z.strictObject({ workId: z.string().min(1) }),
  z.strictObject({ wikidataQid: qidSchema }),
]);

export const markBodySchema = z.strictObject({ curious: z.boolean() });

export const curiousResponseSchema = z.strictObject({
  works: z.array(workSchema),
  nextCursor: nextCursorSchema,
});

export const sourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("url"), url: httpUrl }),
  z.strictObject({
    kind: z.literal("paste"),
    text: z.string().trim().min(1).max(MAX_PASTE_CHARS),
    label: z.string().trim().min(1).max(200).optional(),
    url: httpUrl.optional(),
  }),
]);

export const createInvestigationBodySchema = z.strictObject({
  entityId: z.string().min(1),
  sources: z.array(sourceSchema).min(1).max(10),
});

export const investigationCreatedSchema = z.strictObject({
  jobId: z.string(),
  estimateJpy: z.number(),
  remainingJpy: z.number(),
});

export const investigationStatusSchema = z.strictObject({
  id: z.string(),
  entityId: z.string(),
  state: z.enum(JOB_STATES),
  stage: z.enum(JOB_STAGES).nullable(),
  estimateJpy: z.number(),
  costJpy: z.number(),
  droppedQuotes: z.number().int().nullable(),
  newEdges: z.strictObject({ unverified: z.number().int(), pending: z.number().int() }).nullable(),
  newOverlaps: z.array(entitySummarySchema).nullable(),
  error: z.string().nullable(),
});

export const resolutionQueueResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      edge: z.strictObject({
        id: z.string(),
        subject: entitySummarySchema,
        polarity: polaritySchema,
        attribution: attributionSchema,
      }),
      rawName: z.string(),
      quote: z.string(),
      candidates: z.array(candidateSchema),
      candidatesError: z.string().nullable(),
    }),
  ),
  nextCursor: nextCursorSchema,
});

export const resolveBodySchema = z.union([
  z.strictObject({ entityId: z.string().min(1), addAlias: z.boolean().optional() }),
  z.strictObject({ createLocal: z.strictObject({ displayName: name, kind: entityKindSchema }) }),
  z.strictObject({ discard: z.literal(true) }),
]);

export const resolveResponseSchema = z.union([
  edgeDetailSchema,
  z.strictObject({ discarded: z.literal(true), edgeId: z.string() }),
]);

export const aliasBodySchema = z.strictObject({
  name,
  lang: z
    .string()
    .regex(/^[a-z]{2,3}$/)
    .default("ja"),
});

export const aliasResponseSchema = z.strictObject({
  entity: entitySchema,
  resolvedEdges: z.number().int(),
});

export const budgetResponseSchema = z.strictObject({
  month: z.string(),
  limitJpy: z.number(),
  settledJpy: z.number(),
  reservedJpy: z.number(),
  remainingJpy: z.number(),
  rate: z.number(),
  avgPerJobJpy: z.number().nullable(),
  cacheHitRate: z.number().nullable(),
});

export const settingsSchema = z.strictObject({
  model: z.string().min(1),
  jpyPerUsd: z.number().positive(),
  monthlyLimitJpy: z.number().positive(),
  showPastLike: z.boolean(),
  bookLink: z.string().min(1).nullable(),
  musicLink: z.string().min(1).nullable(),
  filmLink: z.string().min(1).nullable(),
});

/** PUT /api/settings は、変える項目だけを送ってよい */
export const settingsBodySchema = settingsSchema.partial();
