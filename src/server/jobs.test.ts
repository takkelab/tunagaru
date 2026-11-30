// 契約テスト（調査・予算・設定。docs/spec/process.md ステップ6 の完了条件1）。本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  budgetResponseSchema,
  investigationCreatedSchema,
  investigationStatusSchema,
  seedsResponseSchema,
  settingsSchema,
} from "../shared/contract/index.ts";
import { ARTICLE_C, call, serverFixture, shaped, URL_C } from "./__tests__/fixture.ts";

const PASTE_C = { kind: "paste", text: ARTICLE_C, label: "架空のエッセイ" };

describe("POST・GET /api/investigations", () => {
  it("202 で見積もりと残額を返し、裏で実行したジョブの結果を返す", async () => {
    const fx = await serverFixture();
    const created = shaped(
      investigationCreatedSchema,
      await call(fx.app, "POST", "/api/investigations", {
        entityId: fx.morino.id,
        sources: [PASTE_C],
      }),
      202,
    );
    expect(created.estimateJpy).toBeGreaterThan(0);
    expect(created.remainingJpy).toBeCloseTo(500 - 0.002 * 150);

    await fx.queue.drain();
    const done = shaped(
      investigationStatusSchema,
      await call(fx.app, "GET", `/api/investigations/${created.jobId}`),
    );
    expect(done).toEqual({
      id: created.jobId,
      entityId: fx.morino.id,
      state: "done",
      stage: null,
      estimateJpy: created.estimateJpy,
      costJpy: 0.001 * 150,
      droppedQuotes: 0,
      // 白石港への線はすでにあるので、根拠が増えるだけ（新しい線にも重なりにもならない）
      newEdges: { unverified: 1, pending: 0 },
      newOverlaps: [],
      error: null,
    });
  });

  it("実行中は、起点の一覧で調査中になり、段階を返す", async () => {
    const fx = await serverFixture();
    // LLM の応答を止めておき、実行中の状態を見る
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const structured = fx.inv.llm.structured.bind(fx.inv.llm);
    fx.inv.llm.structured = async (request) => {
      await gate;
      return structured(request);
    };
    const created = shaped(
      investigationCreatedSchema,
      await call(fx.app, "POST", "/api/investigations", {
        entityId: fx.morino.id,
        sources: [PASTE_C],
      }),
      202,
    );
    const seeds = shaped(seedsResponseSchema, await call(fx.app, "GET", "/api/seeds"));
    expect(seeds.seeds.find((s) => s.entity.id === fx.morino.id)?.investigating).toBe(true);
    const status = shaped(
      investigationStatusSchema,
      await call(fx.app, "GET", `/api/investigations/${created.jobId}`),
    );
    expect([status.state, status.stage, status.newEdges, status.costJpy]).toEqual([
      "running",
      "extract",
      null,
      0,
    ]);
    release();
    await fx.queue.drain();
    const done = shaped(
      investigationStatusSchema,
      await call(fx.app, "GET", `/api/investigations/${created.jobId}`),
    );
    expect([done.state, done.stage]).toEqual(["done", null]);
  });
});

describe("記事の取得", () => {
  it("見積もりで取った記事を、ジョブの実行で取り直さない", async () => {
    const fx = await serverFixture();
    const created = shaped(
      investigationCreatedSchema,
      await call(fx.app, "POST", "/api/investigations", {
        entityId: fx.morino.id,
        sources: [{ kind: "url", url: URL_C }],
      }),
      202,
    );
    await fx.queue.drain();
    const done = shaped(
      investigationStatusSchema,
      await call(fx.app, "GET", `/api/investigations/${created.jobId}`),
    );
    expect([done.state, done.newEdges]).toEqual(["done", { unverified: 1, pending: 0 }]);
    expect(fx.base.pages.calls.filter((u) => u === URL_C)).toEqual([URL_C]);
  });

  it("予算を超えて受け付けなかった調査では、本文を保存しない", async () => {
    const fx = await serverFixture();
    await call(fx.app, "PUT", "/api/settings", { monthlyLimitJpy: 0.01 });
    await call(fx.app, "POST", "/api/investigations", {
      entityId: fx.morino.id,
      sources: [{ kind: "url", url: URL_C }],
    });
    expect(fx.inv.repo.findLatestSourceDocByUrl(URL_C)).toBeNull();
  });
});

describe("GET /api/budget", () => {
  it("当月の使用額・残額・調査1回あたりの平均・キャッシュヒット率", async () => {
    const fx = await serverFixture();
    expect(shaped(budgetResponseSchema, await call(fx.app, "GET", "/api/budget"))).toEqual({
      month: "2026-11",
      limitJpy: 500,
      settledJpy: 0.002 * 150,
      reservedJpy: 0,
      remainingJpy: 500 - 0.002 * 150,
      rate: 150,
      avgPerJobJpy: 0.001 * 150,
      cacheHitRate: 0,
    });
  });
});

describe("GET・PUT /api/settings", () => {
  it("既定値を返し、変えた項目だけを保存する。予算の上限は次の調査から効く", async () => {
    const fx = await serverFixture();
    expect(shaped(settingsSchema, await call(fx.app, "GET", "/api/settings"))).toEqual({
      model: "claude-haiku-5-5",
      jpyPerUsd: 150,
      monthlyLimitJpy: 500,
      showPastLike: false,
      bookLink: "amazon",
      musicLink: "spotify",
      filmLink: null,
    });
    const saved = shaped(
      settingsSchema,
      await call(fx.app, "PUT", "/api/settings", { monthlyLimitJpy: 300, showPastLike: true }),
    );
    expect([saved.monthlyLimitJpy, saved.showPastLike, saved.jpyPerUsd]).toEqual([300, true, 150]);
    const budget = shaped(budgetResponseSchema, await call(fx.app, "GET", "/api/budget"));
    expect(budget.limitJpy).toBe(300);
  });
});
