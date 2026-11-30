// 調査・予算・設定のルート（docs/spec/api.md#エンドポイント）
import { Hono } from "hono";
import { AppError } from "../../app/errors.ts";
import { budgetView } from "../../app/usecases/budget.ts";
import { investigationStatus, startInvestigation } from "../../app/usecases/investigations.ts";
import { type AppSettings, saveSettings } from "../../app/usecases/settings.ts";
import {
  budgetResponseSchema,
  createInvestigationBodySchema,
  investigationCreatedSchema,
  investigationStatusSchema,
  settingsBodySchema,
  settingsSchema,
} from "../../shared/contract/index.ts";
import { currentSettings, type ServerContext, send } from "../context.ts";
import { readBody } from "../http.ts";

type ApiSettings = ReturnType<typeof settingsSchema.parse>;

function toApi(s: AppSettings): ApiSettings {
  return {
    model: s.model,
    jpyPerUsd: s.yenPerUsd,
    monthlyLimitJpy: s.monthlyLimitYen,
    showPastLike: s.showPastLike,
    bookLink: s.bookLink,
    musicLink: s.musicLink,
    filmLink: s.filmLink,
  };
}

function fromApi(
  s: { [K in keyof ApiSettings]?: ApiSettings[K] | undefined },
): Partial<AppSettings> {
  const out: Partial<AppSettings> = {};
  if (s.model !== undefined) out.model = s.model;
  if (s.jpyPerUsd !== undefined) out.yenPerUsd = s.jpyPerUsd;
  if (s.monthlyLimitJpy !== undefined) out.monthlyLimitYen = s.monthlyLimitJpy;
  if (s.showPastLike !== undefined) out.showPastLike = s.showPastLike;
  if (s.bookLink !== undefined) out.bookLink = s.bookLink;
  if (s.musicLink !== undefined) out.musicLink = s.musicLink;
  if (s.filmLink !== undefined) out.filmLink = s.filmLink;
  return out;
}

export function jobRoutes(ctx: ServerContext): Hono {
  const { inv, queue } = ctx;
  const r = new Hono();

  r.post("/investigations", async (c) => {
    const body = await readBody(c, createInvestigationBodySchema);
    const notReady = ctx.llmReady();
    if (notReady) throw new AppError("upstream_unavailable", notReady);
    const started = await startInvestigation(inv, queue, body);
    return send(c, investigationCreatedSchema, started, 202);
  });

  r.get("/investigations/:id", (c) =>
    send(c, investigationStatusSchema, investigationStatus(inv, queue, c.req.param("id"))),
  );

  r.get("/budget", (c) => send(c, budgetResponseSchema, budgetView(inv)));

  r.get("/settings", (c) => send(c, settingsSchema, toApi(currentSettings(ctx))));

  r.put("/settings", async (c) => {
    const body = await readBody(c, settingsBodySchema);
    const saved = saveSettings(inv, ctx.defaults, fromApi(body), ctx.knownModels);
    return send(c, settingsSchema, toApi(saved));
  });

  return r;
}
