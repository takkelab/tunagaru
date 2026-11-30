// 契約テスト（読み出しの正常系。docs/spec/process.md ステップ6 の完了条件1）。
// レスポンスを contract のスキーマで検証し、中身も丸ごと比べる。人物・作品・本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  edgeDetailSchema,
  entitySchema,
  healthResponseSchema,
  overlapsResponseSchema,
  searchResponseSchema,
  seedsResponseSchema,
  shelfResponseSchema,
} from "../shared/contract/index.ts";
import { ARTICLE_A, call, QID, serverFixture, shaped } from "./__tests__/fixture.ts";

const summary = (e: { id: string; displayName: string; wikidataQid: string | null }) => ({
  id: e.id,
  kind: "person",
  displayName: e.displayName,
  wikidataQid: e.wikidataQid,
  description: null,
  isSeed: false,
});
const seedSummary = (e: Parameters<typeof summary>[0]) => ({ ...summary(e), isSeed: true });

describe("GET /api/health", () => {
  it("{ ok: true } を返す", async () => {
    const { app } = await serverFixture();
    expect(shaped(healthResponseSchema, await call(app, "GET", "/api/health"))).toEqual({
      ok: true,
    });
  });
});

describe("GET /api/search", () => {
  it("ローカルの主体を先に、Wikidata の人物を後に返す（ローカルにある QID は Wikidata 側に出さない）", async () => {
    const { app, entity } = await serverFixture();
    const local = shaped(searchResponseSchema, await call(app, "GET", "/api/search?q=川辺みどり"));
    expect(local).toEqual({ local: [summary(entity(QID.kawabe))], wikidata: [] });

    const remote = shaped(searchResponseSchema, await call(app, "GET", "/api/search?q=架空の詩人"));
    expect(remote).toEqual({
      local: [],
      wikidata: [{ qid: QID.poet, label: "架空の詩人", description: null }],
    });
  });
});

describe("GET /api/entities/:id", () => {
  it("別名と、Wikipedia・Wikidata へのリンクを返す", async () => {
    const { app, morino } = await serverFixture();
    const body = shaped(entitySchema, await call(app, "GET", `/api/entities/${morino.id}`));
    expect(body).toEqual({
      ...seedSummary(morino),
      seedAt: morino.seedAt,
      aliases: [{ name: "森野しずく", lang: "ja" }],
      memberOf: [],
      members: [],
      links: [
        {
          label: "Wikipedia（日本語）",
          url: `https://www.wikidata.org/wiki/Special:GoToLinkedPage/jawiki/${QID.morino}`,
        },
        {
          label: "Wikipedia（英語）",
          url: `https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/${QID.morino}`,
        },
        { label: "Wikidata", url: `https://www.wikidata.org/wiki/${QID.morino}` },
      ],
      redirectedFrom: null,
    });
  });

  it("統合された主体を指定すると、統合先の内容と redirectedFrom を返す", async () => {
    const { app, inv, morino } = await serverFixture();
    const old = {
      ...morino,
      id: "ent_old",
      wikidataQid: null,
      seedAt: null,
      redirectTo: morino.id,
    };
    inv.repo.insertEntity(old, []);
    const body = shaped(entitySchema, await call(app, "GET", "/api/entities/ent_old"));
    expect([body.id, body.redirectedFrom]).toEqual([morino.id, "ent_old"]);
  });
});

describe("GET /api/seeds", () => {
  it("起点ごとの「好き」の数・本文の数・調査中かどうか", async () => {
    const { app, morino, haitani } = await serverFixture();
    expect(shaped(seedsResponseSchema, await call(app, "GET", "/api/seeds"))).toEqual({
      seeds: [
        { entity: seedSummary(morino), likeCount: 2, sourceCount: 1, investigating: false },
        { entity: seedSummary(haitani), likeCount: 2, sourceCount: 1, investigating: false },
      ],
    });
  });
});

describe("GET /api/overlaps", () => {
  it("2人の起点が好きな作り手をカードで返す。作品のないカードには代表作を「入口の候補」として出す", async () => {
    const { app, morino, haitani, entity } = await serverFixture();
    const body = shaped(overlapsResponseSchema, await call(app, "GET", "/api/overlaps"));
    expect(body.totalCount).toBe(2);
    expect(body.nextCursor).toBeNull();
    const [kawabe, shiraishi] = body.overlaps;
    expect(kawabe?.creator).toEqual(summary(entity(QID.kawabe)));
    expect(kawabe?.rows.map((r) => [r.seed.id, r.works, r.status, r.caution])).toEqual([
      [morino.id, [{ workId: null, title: "夜の温室" }], "unverified", false],
      [haitani.id, [], "unverified", false],
    ]);
    expect(kawabe?.rows[0]?.sourceUrl).toBe("https://example.com/interview-morino");
    expect(kawabe?.entryWorks).toEqual([]);
    expect(shiraishi?.creator.displayName).toBe("白石港");
    expect(shiraishi?.entryWorks).toEqual([{ wikidataQid: QID.harborSong, title: "港の歌" }]);
  });

  it("limit と cursor でページを分ける", async () => {
    const { app } = await serverFixture();
    const first = shaped(overlapsResponseSchema, await call(app, "GET", "/api/overlaps?limit=1"));
    expect([first.overlaps.length, first.nextCursor]).toEqual([1, "1"]);
    const second = shaped(
      overlapsResponseSchema,
      await call(app, "GET", "/api/overlaps?limit=1&cursor=1"),
    );
    expect([second.overlaps[0]?.creator.displayName, second.nextCursor]).toEqual(["白石港", null]);
  });

  it("Wikidata に接続できなくても、入口の候補を空にして一覧は返す", async () => {
    const { app, wikidata } = await serverFixture();
    wikidata.down = true;
    const body = shaped(overlapsResponseSchema, await call(app, "GET", "/api/overlaps"));
    expect(body.overlaps.map((o) => o.entryWorks)).toEqual([[], []]);
  });
});

describe("GET /api/entities/:id/shelf", () => {
  it("棚の行と、根拠になった記事の一覧を返す", async () => {
    const { app, morino, haitani } = await serverFixture();
    const body = shaped(
      shelfResponseSchema,
      await call(app, "GET", `/api/entities/${morino.id}/shelf`),
    );
    expect(body.items.map((i) => [i.creator.displayName, i.overlapSeedCount])).toEqual([
      ["川辺みどり", 2],
      ["白石港", 2],
    ]);
    expect(body.items[0]?.otherSeeds).toEqual([seedSummary(haitani)]);
    expect(body.items[0]?.evidence[0]?.quote).toBe(
      "川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました",
    );
    expect(body.sources).toEqual([
      {
        sourceDocId: body.items[0]?.evidence[0]?.sourceDocId,
        title: "架空のインタビュー",
        url: "https://example.com/interview-morino",
        fetchedAt: "2026-11-29T00:00:00.000Z",
        likeCount: 2,
      },
    ]);
    expect(body.nextCursor).toBeNull();
  });
});

describe("GET /api/edges/:id", () => {
  it("根拠に、本文のキャッシュから切り出した前後の文脈を付ける", async () => {
    const { app, morino } = await serverFixture();
    const shelf = shaped(
      shelfResponseSchema,
      await call(app, "GET", `/api/entities/${morino.id}/shelf`),
    );
    const edgeId = shelf.items[0]?.edgeIds[0] ?? "";
    const body = shaped(edgeDetailSchema, await call(app, "GET", `/api/edges/${edgeId}`));
    const [ev] = body.evidence;
    expect([body.subject.id, body.object?.displayName, body.status, body.objectNameRaw]).toEqual([
      morino.id,
      "川辺みどり",
      "unverified",
      "川辺みどり",
    ]);
    expect(ARTICLE_A.slice(ev?.spanStart, ev?.spanEnd)).toBe(ev?.quote);
    expect(ev?.contextBefore).toBe(ARTICLE_A.slice(0, ev?.spanStart).slice(-100));
    expect(ev?.contextAfter).toBe(ARTICLE_A.slice(ev?.spanEnd).slice(0, 100));
    expect([ev?.workTitleRaw, ev?.fetchedAt, ev?.translation]).toEqual([
      "夜の温室",
      "2026-11-29T00:00:00.000Z",
      null,
    ]);
  });
});
