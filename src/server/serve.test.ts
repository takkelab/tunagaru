// サーバーが 127.0.0.1 にだけ bind することを確かめる（docs/spec/process.md ステップ6 の完了条件4、ADR 0001）
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { HOST, startServer } from "./serve.ts";

describe("startServer", () => {
  it("0.0.0.0 ではなく 127.0.0.1 で待ち受ける", async () => {
    expect(HOST).toBe("127.0.0.1");
    const server = await startServer(new Hono(), 0);
    try {
      expect(server.host).toBe("127.0.0.1");
      expect(server.port).toBeGreaterThan(0);
    } finally {
      await server.close();
    }
  });
});
