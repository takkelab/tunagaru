// API のアプリ（Hono）。ルートを /api の下にまとめ、エラーを共通の形にする（docs/spec/api.md#共通）
import { Hono } from "hono";
import { healthResponseSchema } from "../shared/contract/index.ts";
import { type ServerContext, send } from "./context.ts";
import { guard } from "./guard.ts";
import { errorResponse, toErrorResponse } from "./http.ts";
import { edgeRoutes } from "./routes/edges.ts";
import { entityRoutes } from "./routes/entities.ts";
import { jobRoutes } from "./routes/jobs.ts";
import { workRoutes } from "./routes/works.ts";

export function createApp(ctx: ServerContext): Hono {
  const api = new Hono();
  api.get("/health", (c) => send(c, healthResponseSchema, { ok: true }));
  api.route("/", entityRoutes(ctx));
  api.route("/", edgeRoutes(ctx));
  api.route("/", workRoutes(ctx));
  api.route("/", jobRoutes(ctx));

  const app = new Hono();
  app.use("*", guard(ctx.access));
  app.route("/api", api);
  app.notFound((c) => errorResponse(c, "not_found", `${c.req.method} ${c.req.path} はありません`));
  app.onError((e, c) => toErrorResponse(c, e));
  return app;
}
