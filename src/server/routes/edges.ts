// 線・根拠・名寄せ待ちのルート（docs/spec/api.md#エンドポイント）
import { Hono } from "hono";
import { assignEvidenceWork, edgeDetail } from "../../app/usecases/edge-detail.ts";
import { resolutionQueue, resolveQueued } from "../../app/usecases/resolution-queue.ts";
import { approveEdge, rejectEdge } from "../../app/usecases/review.ts";
import {
  edgeDetailSchema,
  patchEdgeBodySchema,
  patchEvidenceBodySchema,
  resolutionQueueResponseSchema,
  resolveBodySchema,
  resolveResponseSchema,
} from "../../shared/contract/index.ts";
import type { ServerContext } from "../context.ts";
import { send } from "../context.ts";
import { readBody, readPage } from "../http.ts";

export function edgeRoutes(ctx: ServerContext): Hono {
  const { inv } = ctx;
  const r = new Hono();

  r.get("/edges/:id", (c) => send(c, edgeDetailSchema, edgeDetail(inv, c.req.param("id"))));

  r.patch("/edges/:id", async (c) => {
    const body = await readBody(c, patchEdgeBodySchema);
    const id = c.req.param("id");
    if (body.status === "approved") approveEdge(inv, id);
    else rejectEdge(inv, id, body.reason || null);
    return send(c, edgeDetailSchema, edgeDetail(inv, id));
  });

  r.patch("/evidence/:id", async (c) => {
    const body = await readBody(c, patchEvidenceBodySchema);
    const edgeId = await assignEvidenceWork(inv, c.req.param("id"), body);
    return send(c, edgeDetailSchema, edgeDetail(inv, edgeId));
  });

  r.get("/queues/resolution", async (c) => {
    const { offset, limit } = readPage(c);
    return send(c, resolutionQueueResponseSchema, await resolutionQueue(inv, offset, limit));
  });

  r.post("/edges/:id/resolve", async (c) => {
    const body = await readBody(c, resolveBodySchema);
    const id = c.req.param("id");
    const outcome = await resolveQueued(inv, id, body);
    if (outcome.kind === "discarded") {
      return send(c, resolveResponseSchema, { discarded: true, edgeId: id });
    }
    return send(c, resolveResponseSchema, edgeDetail(inv, outcome.edgeId));
  });

  return r;
}
