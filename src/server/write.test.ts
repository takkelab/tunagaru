// 契約テスト（書き込みの正常系。docs/spec/process.md ステップ6 の完了条件1）。人物・作品・本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  aliasResponseSchema,
  curiousResponseSchema,
  edgeDetailSchema,
  entitySchema,
  overlapsResponseSchema,
  resolutionQueueResponseSchema,
  resolveResponseSchema,
  seedsResponseSchema,
  shelfResponseSchema,
  workSchema,
} from "../shared/contract/index.ts";
import { call, QID, serverFixture, shaped } from "./__tests__/fixture.ts";

async function firstEdgeOf(fx: Awaited<ReturnType<typeof serverFixture>>, seedId: string) {
  const shelf = shaped(
    shelfResponseSchema,
    await call(fx.app, "GET", `/api/entities/${seedId}/shelf`),
  );
  const item = shelf.items[0];
  if (!item) throw new Error("棚が空です");
  return item;
}

describe("POST /api/entities", () => {
  it("Wikidata の候補から作る。同じ QID なら既存のものを返す", async () => {
    const { app } = await serverFixture();
    const created = shaped(
      entitySchema,
      await call(app, "POST", "/api/entities", { wikidataQid: QID.poet }),
    );
    expect([created.displayName, created.wikidataQid, created.isSeed]).toEqual([
      "架空の詩人",
      QID.poet,
      false,
    ]);
    const again = shaped(
      entitySchema,
      await call(app, "POST", "/api/entities", { wikidataQid: QID.poet }),
    );
    expect(again.id).toBe(created.id);
  });

  it("QID のないローカルの人物を作る", async () => {
    const { app } = await serverFixture();
    const body = shaped(
      entitySchema,
      await call(app, "POST", "/api/entities", { displayName: "架空の編集者", kind: "person" }),
    );
    expect([body.displayName, body.wikidataQid, body.links]).toEqual(["架空の編集者", null, []]);
  });
});

describe("PUT・DELETE /api/seeds/:entityId", () => {
  it("起点に追加し、外す。外しても線は残る", async () => {
    const { app, ctx, morino } = await serverFixture();
    const removed = shaped(entitySchema, await call(app, "DELETE", `/api/seeds/${morino.id}`));
    expect([removed.isSeed, removed.seedAt]).toEqual([false, null]);
    const seeds = shaped(seedsResponseSchema, await call(app, "GET", "/api/seeds"));
    expect(seeds.seeds.map((s) => s.entity.displayName)).toEqual(["灰谷ルカ"]);
    expect(
      ctx.inv.repo.listCountedEdges({ statuses: ["unverified"], polarities: ["likes"] }),
    ).not.toEqual([]);

    const added = shaped(entitySchema, await call(app, "PUT", `/api/seeds/${morino.id}`));
    expect(added.isSeed).toBe(true);
  });
});

describe("PATCH /api/edges/:id", () => {
  it("確認すると approved になり、重なりの確認の数が増える", async () => {
    const fx = await serverFixture();
    const item = await firstEdgeOf(fx, fx.morino.id);
    const body = shaped(
      edgeDetailSchema,
      await call(fx.app, "PATCH", `/api/edges/${item.edgeIds[0]}`, { status: "approved" }),
    );
    expect(body.status).toBe("approved");
    const overlaps = shaped(overlapsResponseSchema, await call(fx.app, "GET", "/api/overlaps"));
    expect(overlaps.overlaps[0]?.approvedSeedCount).toBe(1);
  });

  it("却下すると rejected になり、重なりから消える", async () => {
    const fx = await serverFixture();
    const item = await firstEdgeOf(fx, fx.morino.id);
    const body = shaped(
      edgeDetailSchema,
      await call(fx.app, "PATCH", `/api/edges/${item.edgeIds[0]}`, {
        status: "rejected",
        reason: "別の人の話",
      }),
    );
    expect(body.status).toBe("rejected");
    const overlaps = shaped(overlapsResponseSchema, await call(fx.app, "GET", "/api/overlaps"));
    expect(overlaps.overlaps.map((o) => o.creator.displayName)).toEqual(["白石港"]);
  });
});

describe("PATCH /api/evidence/:id と作品", () => {
  it("Wikidata の作品を確定し、作品の詳細と「気になる」の一覧に出る", async () => {
    const fx = await serverFixture();
    const item = await firstEdgeOf(fx, fx.morino.id);
    const evidenceId = item.evidence[0]?.evidenceId ?? "";
    const detail = shaped(
      edgeDetailSchema,
      await call(fx.app, "PATCH", `/api/evidence/${evidenceId}`, { wikidataQid: QID.greenhouse }),
    );
    const workId = detail.evidence[0]?.work?.workId ?? "";
    expect(detail.evidence[0]?.work?.title).toBe("夜の温室");

    const work = shaped(workSchema, await call(fx.app, "GET", `/api/works/${workId}`));
    expect(work).toEqual({
      id: workId,
      title: "夜の温室",
      wikidataQid: QID.greenhouse,
      creators: [{ entity: detail.object, role: "author" }],
      seeds: [detail.subject],
      links: [{ label: "Wikidata", url: `https://www.wikidata.org/wiki/${QID.greenhouse}` }],
      curious: false,
      curiousAt: null,
    });

    const marked = shaped(
      workSchema,
      await call(fx.app, "PUT", `/api/works/${workId}/mark`, { curious: true }),
    );
    expect([marked.curious, marked.curiousAt]).toEqual([true, "2026-11-29T00:00:00.000Z"]);
    const curious = shaped(curiousResponseSchema, await call(fx.app, "GET", "/api/works/curious"));
    expect(curious).toEqual({ works: [marked], nextCursor: null });

    const unmarked = shaped(
      workSchema,
      await call(fx.app, "PUT", `/api/works/${workId}/mark`, { curious: false }),
    );
    expect(unmarked.curious).toBe(false);

    // ローカルの作品の ID でも確定できる
    const byId = shaped(
      edgeDetailSchema,
      await call(fx.app, "PATCH", `/api/evidence/${evidenceId}`, { workId }),
    );
    expect(byId.evidence[0]?.work?.workId).toBe(workId);
  });
});

describe("名寄せ待ち", () => {
  async function pendingItem(fx: Awaited<ReturnType<typeof serverFixture>>) {
    const queue = shaped(
      resolutionQueueResponseSchema,
      await call(fx.app, "GET", "/api/queues/resolution"),
    );
    const [item] = queue.items;
    if (!item) throw new Error("名寄せ待ちがありません");
    return { queue, item };
  }

  it("一覧に、LLM が返した名前と引用と候補を出す", async () => {
    const fx = await serverFixture();
    const { queue, item } = await pendingItem(fx);
    expect(queue.nextCursor).toBeNull();
    expect([item.rawName, item.quote, item.candidates, item.candidatesError]).toEqual([
      "謎野ペン太",
      "謎野ペン太さんの短編も好きでした",
      [],
      null,
    ]);
    expect(item.edge.subject.id).toBe(fx.morino.id);
  });

  it("Wikidata に接続できなければ、候補を空にして理由を出す", async () => {
    const fx = await serverFixture();
    fx.wikidata.down = true;
    const { item } = await pendingItem(fx);
    expect(item.candidates).toEqual([]);
    expect(item.candidatesError).toContain("Wikidataに接続できません");
  });

  it("ローカルの人物を作って確定すると、棚に加わる", async () => {
    const fx = await serverFixture();
    const { item } = await pendingItem(fx);
    const body = shaped(
      resolveResponseSchema,
      await call(fx.app, "POST", `/api/edges/${item.edge.id}/resolve`, {
        createLocal: { displayName: "謎野ペン太", kind: "person" },
      }),
    );
    expect("status" in body && [body.status, body.object?.displayName]).toEqual([
      "unverified",
      "謎野ペン太",
    ]);
    const shelf = shaped(
      shelfResponseSchema,
      await call(fx.app, "GET", `/api/entities/${fx.morino.id}/shelf`),
    );
    expect(shelf.items.map((i) => i.creator.displayName)).toContain("謎野ペン太");
  });

  it("既存の主体を選び、LLM が返した名前を別名に足せる", async () => {
    const fx = await serverFixture();
    const { item } = await pendingItem(fx);
    const poet = shaped(
      entitySchema,
      await call(fx.app, "POST", "/api/entities", { wikidataQid: QID.poet }),
    );
    shaped(
      resolveResponseSchema,
      await call(fx.app, "POST", `/api/edges/${item.edge.id}/resolve`, {
        entityId: poet.id,
        addAlias: true,
      }),
    );
    const after = shaped(entitySchema, await call(fx.app, "GET", `/api/entities/${poet.id}`));
    expect(after.aliases.map((a) => a.name)).toContain("謎野ペン太");
  });

  it("破棄すると、一覧から消える", async () => {
    const fx = await serverFixture();
    const { item } = await pendingItem(fx);
    const body = shaped(
      resolveResponseSchema,
      await call(fx.app, "POST", `/api/edges/${item.edge.id}/resolve`, { discard: true }),
    );
    expect(body).toEqual({ discarded: true, edgeId: item.edge.id });
    const queue = shaped(
      resolutionQueueResponseSchema,
      await call(fx.app, "GET", "/api/queues/resolution"),
    );
    expect(queue.items).toEqual([]);
  });
});

describe("POST /api/entities/:id/aliases", () => {
  it("別名を足すと、その名前で語られた名寄せ待ちの線がその主体に確定する", async () => {
    const fx = await serverFixture();
    const poet = shaped(
      entitySchema,
      await call(fx.app, "POST", "/api/entities", { wikidataQid: QID.poet }),
    );
    const body = shaped(
      aliasResponseSchema,
      await call(fx.app, "POST", `/api/entities/${poet.id}/aliases`, { name: "謎野ペン太" }),
    );
    expect(body.resolvedEdges).toBe(1);
    expect(body.entity.aliases).toContainEqual({ name: "謎野ペン太", lang: "ja" });
  });
});
