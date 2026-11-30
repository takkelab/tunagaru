// HTTP サーバーの起動。外部には公開しないので、127.0.0.1 にだけ bind する（ADR 0001、docs/spec/api.md）
import { serve } from "@hono/node-server";
import type { Hono } from "hono";

/** bind する先。0.0.0.0 などに変えられる引数は、わざと持たない */
export const HOST = "127.0.0.1";
export const DEFAULT_PORT = 8787;

export type RunningServer = { port: number; host: string; close(): Promise<void> };

/** port に 0 を渡すと、空いているポートを使う（テスト用） */
export function startServer(app: Hono, port = DEFAULT_PORT): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, hostname: HOST, port }, (info) => {
      resolve({
        port: info.port,
        host: info.address,
        close: () => new Promise<void>((done, fail) => server.close((e) => (e ? fail(e) : done()))),
      });
    });
    server.once("error", reject);
  });
}
