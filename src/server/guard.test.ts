// 別のサイトからの要求を断ることを確かめる（ブラウザから localhost への要求で、設定や調査を変えられないように）
import { describe, expect, it } from "vitest";
import { errorResponseSchema, settingsSchema } from "../shared/contract/index.ts";
import { serverFixture, shaped } from "./__tests__/fixture.ts";
import { accessPolicyFor } from "./guard.ts";

const BODY = JSON.stringify({ monthlyLimitJpy: 100000 });

async function put(headers: Record<string, string>, url = "/api/settings") {
  const fx = await serverFixture();
  const res = await fx.app.request(url, { method: "PUT", body: BODY, headers });
  const limit = fx.inv.budget.monthlyLimitYen;
  return { reply: { status: res.status, json: await res.json() }, limit };
}

describe("guard", () => {
  it.each([
    [
      "別サイトの text/plain（事前確認なしに届く形）",
      { "content-type": "text/plain", origin: "https://evil.example" },
    ],
    ["別サイトからの JSON", { "content-type": "application/json", origin: "https://evil.example" }],
    ["Origin がなくても text/plain", { "content-type": "text/plain" }],
    ["フォームの送信", { "content-type": "application/x-www-form-urlencoded" }],
  ])("%s は 403 で、設定は変わらない", async (_, headers) => {
    const { reply, limit } = await put(headers);
    expect(shaped(errorResponseSchema, reply, 403).error.code).toBe("forbidden");
    expect(limit).toBe(500);
  });

  it("自分の名前でない Host（DNS rebinding）は、読み出しも断る", async () => {
    const fx = await serverFixture();
    const res = await fx.app.request("http://evil.example:8787/api/seeds");
    expect(
      shaped(errorResponseSchema, { status: res.status, json: await res.json() }, 403).error.code,
    ).toBe("forbidden");
  });

  it("自分の画面（同じ origin）と、Origin のない JSON（curl）は通す", async () => {
    for (const headers of [
      { "content-type": "application/json", origin: "http://localhost" },
      { "content-type": "application/json; charset=utf-8" },
    ]) {
      const { reply, limit } = await put(headers);
      expect(shaped(settingsSchema, reply).monthlyLimitJpy).toBe(100000);
      expect(limit).toBe(100000);
    }
  });

  it("本番の許可は 127.0.0.1 と localhost のそのポートだけ", () => {
    expect(accessPolicyFor(8787)).toEqual({
      hosts: ["127.0.0.1:8787", "localhost:8787"],
      origins: ["http://127.0.0.1:8787", "http://localhost:8787"],
    });
  });
});
