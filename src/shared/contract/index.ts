// API と LLM 出力の Zod スキーマ。ここに登録したものは schema/<名前>.json に生成される（pnpm gen:schema）
import type { z } from "zod";
import * as api from "./api.ts";
import { edgeDetailSchema, entitySchema, errorResponseSchema, workSchema } from "./api-common.ts";
import { extractionOutputSchema } from "./extraction.ts";

export * from "./api.ts";
export * from "./api-common.ts";
export {
  extractionOutputJsonSchema,
  extractionOutputSchema,
  type ParseResult,
  parseExtractionOutput,
} from "./extraction.ts";

export const LAYER = "shared/contract";

/** 名前（kebab-case）→ スキーマ */
export const schemas: Record<string, z.ZodType> = {
  "extraction-output": extractionOutputSchema,
  "api-error": errorResponseSchema,
  "api-health": api.healthResponseSchema,
  "api-search": api.searchResponseSchema,
  "api-entity": entitySchema,
  "api-create-entity-body": api.createEntityBodySchema,
  "api-seeds": api.seedsResponseSchema,
  "api-overlaps": api.overlapsResponseSchema,
  "api-shelf": api.shelfResponseSchema,
  "api-edge-detail": edgeDetailSchema,
  "api-patch-edge-body": api.patchEdgeBodySchema,
  "api-patch-evidence-body": api.patchEvidenceBodySchema,
  "api-work": workSchema,
  "api-mark-body": api.markBodySchema,
  "api-curious": api.curiousResponseSchema,
  "api-create-investigation-body": api.createInvestigationBodySchema,
  "api-investigation-created": api.investigationCreatedSchema,
  "api-investigation-status": api.investigationStatusSchema,
  "api-resolution-queue": api.resolutionQueueResponseSchema,
  "api-resolve-body": api.resolveBodySchema,
  "api-resolve": api.resolveResponseSchema,
  "api-alias-body": api.aliasBodySchema,
  "api-alias": api.aliasResponseSchema,
  "api-budget": api.budgetResponseSchema,
  "api-settings": api.settingsSchema,
  "api-settings-body": api.settingsBodySchema,
};
