// 契約テスト（エラー系。docs/spec/process.md ステップ6 の完了条件1）。エラーコードごとに1件以上を、エラーの形で検証する
import { describe, expect, it } from "vitest";
import { errorResponseSchema, shelfResponseSchema } from "../shared/contract/index.ts";
import { ARTICLE_C, call, QID, serverFixture, shaped } from "./__tests__/fixture.ts";

const PASTE_C = { kind: "paste", text: ARTICLE_C, label: "架空のエッセイ" };

async function pendingEdgeId(fx: Awaited<ReturnType<typeof serverFixture>>) {
  const [edge] = fx.inv.repo.listPendingEdges();
  if (!edge) throw new Error("名寄せ待ちがありません");
  return edge.id;
}

describe("validation（400）", () => {
  it.each([
    ["POST", "/api/entities", {}],
    ["POST", "/api/entities", { wikidataQid: "900001" }],
    ["POST", "/api/entities", "{ 壊れた JSON"],
    ["PATCH", "/api/edges/edg_0001", { status: "unknown" }],
    ["POST", "/api/investigations", { entityId: "ent_0001", sources: [] }],
    ["POST", "/api/investigations", { entityId: "ent_0001", sources: [{ kind: "search" }] }],
    ["PUT", "/api/settings", { monthlyLimitJpy: -1 }],
    ["PUT", "/api/settings", { model: "claude-unknown" }],
    ["GET", "/api/search?q=", undefined],
    ["GET", "/api/overlaps?cursor=abc", undefined],
    ["GET", "/api/overlaps?limit=51", undefined],
    ["GET", "/api/overlaps?includePastLike=maybe", undefined],
  ])("%s %s %j", async (method, path, body) => {
    const fx = await serverFixture();
    const err = shaped(errorResponseSchema, await call(fx.app, method, path, body), 400);
    expect(err.error.code).toBe("validation");
  });
});

describe("not_found（404）", () => {
  it.each([
    ["GET", "/api/entities/ent_none"],
    ["GET", "/api/entities/ent_none/shelf"],
    ["PUT", "/api/seeds/ent_none"],
    ["GET", "/api/edges/edg_none"],
    ["GET", "/api/works/wrk_none"],
    ["GET", "/api/investigations/job_none"],
    ["GET", "/api/no-such-endpoint"],
  ])("%s %s", async (method, path) => {
    const fx = await serverFixture();
    const err = shaped(errorResponseSchema, await call(fx.app, method, path), 404);
    expect(err.error.code).toBe("not_found");
  });

  it("Wikidata にない QID から主体を作ろうとした", async () => {
    const fx = await serverFixture();
    const reply = await call(fx.app, "POST", "/api/entities", { wikidataQid: "Q999999" });
    expect(shaped(errorResponseSchema, reply, 404).error.code).toBe("not_found");
  });
});

describe("conflict（409）", () => {
  it("名寄せ待ちの線は、確認も却下もできない", async () => {
    const fx = await serverFixture();
    const id = await pendingEdgeId(fx);
    const reply = await call(fx.app, "PATCH", `/api/edges/${id}`, { status: "approved" });
    expect(shaped(errorResponseSchema, reply, 409).error.code).toBe("conflict");
  });

  it("名寄せ待ちの相手に、話している本人を選べない", async () => {
    const fx = await serverFixture();
    const id = await pendingEdgeId(fx);
    const reply = await call(fx.app, "POST", `/api/edges/${id}/resolve`, {
      entityId: fx.morino.id,
    });
    expect(shaped(errorResponseSchema, reply, 409).error.code).toBe("conflict");
  });

  it("確定した線は、名寄せ待ちとして確定し直せない", async () => {
    const fx = await serverFixture();
    const shelf = shaped(
      shelfResponseSchema,
      await call(fx.app, "GET", `/api/entities/${fx.morino.id}/shelf`),
    );
    const reply = await call(fx.app, "POST", `/api/edges/${shelf.items[0]?.edgeIds[0]}/resolve`, {
      discard: true,
    });
    expect(shaped(errorResponseSchema, reply, 409).error.code).toBe("conflict");
  });

  it("線の相手が作り手でない作品は、根拠の作品にできない", async () => {
    const fx = await serverFixture();
    const shelf = shaped(
      shelfResponseSchema,
      await call(fx.app, "GET", `/api/entities/${fx.morino.id}/shelf`),
    );
    const evidenceId = shelf.items[0]?.evidence[0]?.evidenceId;
    const reply = await call(fx.app, "PATCH", `/api/evidence/${evidenceId}`, {
      wikidataQid: QID.otherNovel,
    });
    expect(shaped(errorResponseSchema, reply, 409).error.code).toBe("conflict");
  });
});

describe("budget_exceeded（402）", () => {
  it("見積もりが予算の残りを超える調査は受け付けず、ジョブも作らない", async () => {
    const fx = await serverFixture();
    await call(fx.app, "PUT", "/api/settings", { monthlyLimitJpy: 0.01 });
    const reply = await call(fx.app, "POST", "/api/investigations", {
      entityId: fx.morino.id,
      sources: [PASTE_C],
    });
    const err = shaped(errorResponseSchema, reply, 402);
    expect(err.error.code).toBe("budget_exceeded");
    expect(err.error.message).toMatch(/^今月の残額は-?[\d.]+円です（見積もり[\d.]+円）$/);
    expect(fx.inv.repo.nextQueuedJob()).toBeNull();
  });
});

describe("upstream_unavailable（502）", () => {
  it("Wikidata に接続できなければ、検索は 502", async () => {
    const fx = await serverFixture();
    fx.wikidata.down = true;
    const reply = await call(fx.app, "GET", "/api/search?q=川辺みどり");
    const err = shaped(errorResponseSchema, reply, 502);
    expect([err.error.code, err.error.message]).toEqual([
      "upstream_unavailable",
      "Wikidataに接続できません（Wikidata に接続できません（テスト））",
    ]);
  });

  it("記事を1つも取れなければ、ジョブを作らずに 502", async () => {
    const fx = await serverFixture();
    const reply = await call(fx.app, "POST", "/api/investigations", {
      entityId: fx.morino.id,
      sources: [{ kind: "url", url: "https://example.com/missing" }],
    });
    expect(shaped(errorResponseSchema, reply, 502).error.code).toBe("upstream_unavailable");
    expect(fx.inv.repo.nextQueuedJob()).toBeNull();
  });

  it("API キーがなければ、調査は 502", async () => {
    const fx = await serverFixture({ llmReady: "ANTHROPIC_API_KEY がありません" });
    const reply = await call(fx.app, "POST", "/api/investigations", {
      entityId: fx.morino.id,
      sources: [PASTE_C],
    });
    const err = shaped(errorResponseSchema, reply, 502);
    expect(err.error).toEqual({
      code: "upstream_unavailable",
      message: "ANTHROPIC_API_KEY がありません",
    });
  });
});

describe("internal（500）", () => {
  it("想定外の例外は、エラーの形で 500 にする", async () => {
    const fx = await serverFixture();
    fx.inv.repo.listSeeds = () => {
      throw new Error("壊れた DB（テスト）");
    };
    const err = shaped(errorResponseSchema, await call(fx.app, "GET", "/api/seeds"), 500);
    expect(err.error).toEqual({
      code: "internal",
      message: "サーバーの内部で失敗しました（壊れた DB（テスト））",
    });
  });
});
