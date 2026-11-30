// 作品と「気になる」のルート（docs/spec/api.md#エンドポイント）
import { Hono } from "hono";
import { curiousWorks, setCurious, workView } from "../../app/usecases/works.ts";
import { curiousResponseSchema, markBodySchema, workSchema } from "../../shared/contract/index.ts";
import { type ServerContext, send } from "../context.ts";
import { readBody, readPage } from "../http.ts";

export function workRoutes(ctx: ServerContext): Hono {
  const { inv } = ctx;
  const r = new Hono();

  // /works/:id より先に置く（curious を ID と取り違えないように）
  r.get("/works/curious", (c) => {
    const { offset, limit } = readPage(c);
    const page = curiousWorks(inv.repo, offset, limit);
    return send(c, curiousResponseSchema, { works: page.items, nextCursor: page.nextCursor });
  });

  r.get("/works/:id", (c) => send(c, workSchema, workView(inv.repo, c.req.param("id"))));

  r.put("/works/:id/mark", async (c) => {
    const body = await readBody(c, markBodySchema);
    return send(c, workSchema, setCurious(inv, c.req.param("id"), body.curious));
  });

  return r;
}
