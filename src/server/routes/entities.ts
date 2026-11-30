// 主体・起点・棚・重なりのルート（docs/spec/api.md#エンドポイント）
import { Hono } from "hono";
import { overlapCards, shelfPage } from "../../app/usecases/cards.ts";
import { addSeed, removeSeed } from "../../app/usecases/entities.ts";
import { addAlias } from "../../app/usecases/pending.ts";
import { createEntity, searchEntities } from "../../app/usecases/search.ts";
import { listSeeds } from "../../app/usecases/seeds.ts";
import { canonicalEntity, entityDetail } from "../../app/usecases/views.ts";
import {
  aliasBodySchema,
  aliasResponseSchema,
  createEntityBodySchema,
  entitySchema,
  overlapsResponseSchema,
  searchResponseSchema,
  seedsResponseSchema,
  shelfResponseSchema,
} from "../../shared/contract/index.ts";
import { currentSettings, type ServerContext, send } from "../context.ts";
import { readBody, readPage, readPastLike } from "../http.ts";

export function entityRoutes(ctx: ServerContext): Hono {
  const { inv } = ctx;
  const r = new Hono();
  const canonicalId = (id: string) => canonicalEntity(inv.repo, id).entity.id;
  const pastLike = (c: Parameters<typeof readPastLike>[0]) => ({
    includePastLike: readPastLike(c, currentSettings(ctx).showPastLike),
  });

  r.get("/search", async (c) =>
    send(c, searchResponseSchema, await searchEntities(inv, c.req.query("q") ?? "")),
  );

  r.post("/entities", async (c) => {
    const body = await readBody(c, createEntityBodySchema);
    const entity = await createEntity(inv, body);
    return send(c, entitySchema, entityDetail(inv.repo, entity.id));
  });

  r.get("/entities/:id", (c) => send(c, entitySchema, entityDetail(inv.repo, c.req.param("id"))));

  r.get("/seeds", (c) => send(c, seedsResponseSchema, { seeds: listSeeds(inv.repo, pastLike(c)) }));

  r.put("/seeds/:entityId", (c) => {
    const entity = addSeed(inv, canonicalId(c.req.param("entityId")));
    return send(c, entitySchema, entityDetail(inv.repo, entity.id));
  });

  r.delete("/seeds/:entityId", (c) => {
    const entity = removeSeed(inv, canonicalId(c.req.param("entityId")));
    return send(c, entitySchema, entityDetail(inv.repo, entity.id));
  });

  r.get("/overlaps", async (c) => {
    const { offset, limit } = readPage(c);
    const page = await overlapCards(inv, pastLike(c), offset, limit);
    return send(c, overlapsResponseSchema, {
      overlaps: page.items,
      nextCursor: page.nextCursor,
      totalCount: page.totalCount,
    });
  });

  r.get("/entities/:id/shelf", (c) => {
    const { offset, limit } = readPage(c);
    const page = shelfPage(inv.repo, c.req.param("id"), pastLike(c), offset, limit);
    return send(c, shelfResponseSchema, page);
  });

  r.post("/entities/:id/aliases", async (c) => {
    const body = await readBody(c, aliasBodySchema);
    const id = canonicalId(c.req.param("id"));
    const { resolvedEdges } = await addAlias(inv, id, body);
    return send(c, aliasResponseSchema, { entity: entityDetail(inv.repo, id), resolvedEdges });
  });

  return r;
}
