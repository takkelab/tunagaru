// 完了条件6: 重なりのクエリ（実際の SQLite）。2人の起点から線がある作り手だけが出る、
// rejected・dislikes・denies_influence は数えない、起点同士の線も数える、確認の数。
// 並び順そのものは src/domain/overlap.test.ts の表形式のテストで確かめる
import { describe, expect, it } from "vitest";
import type { EdgeRecord } from "../../app/ports/repo.ts";
import { addSeed, createLocalEntity, removeSeed } from "../../app/usecases/entities.ts";
import { getShelf, listOverlaps } from "../../app/usecases/overlaps.ts";
import type { EdgeStatus } from "../../domain/edge.ts";
import type { Polarity } from "../../domain/statement.ts";
import { addSourceDoc, statement, type TestContext, testContext } from "./test-support.ts";

const OPTIONS = { includePastLike: false };

/** 線と根拠を直接入れる（名寄せを通さずに、状態と極性の組み合わせを作るため） */
function link(
  ctx: TestContext,
  subjectId: string,
  objectId: string,
  options: { status?: EdgeStatus; polarity?: Polarity; quotes?: string[] } = {},
): string {
  const now = ctx.clock.now().toISOString();
  const edge: EdgeRecord = {
    id: ctx.ids.newId("edge"),
    subjectId,
    objectId,
    polarity: options.polarity ?? "likes",
    attribution: "self",
    status: options.status ?? "unverified",
    origin: "llm",
    createdAt: now,
    updatedAt: now,
  };
  ctx.repo.insertEdge(edge);
  const doc = addSourceDoc(ctx, `https://example.com/${edge.id}`);
  for (const q of options.quotes ?? [`${edge.id} の引用（架空）`]) {
    const s = statement("相手", q);
    ctx.repo.insertEvidence({
      id: ctx.ids.newId("evidence"),
      edgeId: edge.id,
      sourceDocId: doc,
      spanStart: s.evidence.spanStart,
      spanEnd: s.evidence.spanEnd,
      quote: s.evidence.text,
      quoteHash: s.evidence.quoteHash,
      match: "exact",
      startSec: null,
      workId: null,
      workTitleRaw: "架空の作品",
      translation: null,
      objectNameRaw: "相手",
    });
  }
  return edge.id;
}

function setup() {
  const ctx = testContext();
  const person = (displayName: string) =>
    createLocalEntity(ctx, { displayName, kind: "person", lang: "ja" }).id;
  const seed = (displayName: string) => addSeed(ctx, person(displayName)).id;
  return {
    ctx,
    a: seed("起点A"),
    b: seed("起点B"),
    c: seed("起点C"),
    x: person("作家X"),
    y: person("作家Y"),
    z: person("作家Z"),
    person,
  };
}

const counts = (ctx: TestContext, options = OPTIONS) =>
  listOverlaps(ctx.repo, options).map((o) => [
    o.creatorName,
    o.seedCount,
    o.approvedSeedCount,
    o.evidenceCount,
  ]);

describe("重なりのクエリ", () => {
  it("2人以上の起点から線がある作り手だけが出る", () => {
    const { ctx, a, b, x, y } = setup();
    link(ctx, a, x);
    link(ctx, b, x);
    link(ctx, a, y);
    expect(counts(ctx)).toEqual([["作家X", 2, 0, 2]]);
  });

  it.each<[string, { status?: EdgeStatus; polarity?: Polarity }]>([
    ["rejected", { status: "rejected" }],
    ["dislikes", { polarity: "dislikes" }],
    ["denies_influence", { polarity: "denies_influence" }],
    ["past_like（既定では数えない）", { polarity: "past_like" }],
  ])("%s の線は数えない", (_, options) => {
    const { ctx, a, b, x } = setup();
    link(ctx, a, x);
    link(ctx, b, x, options);
    expect(counts(ctx)).toEqual([]);
  });

  it("influenced_by は数え、設定で past_like も数える", () => {
    const { ctx, a, b, c, x } = setup();
    link(ctx, a, x, { polarity: "influenced_by" });
    link(ctx, b, x);
    link(ctx, c, x, { polarity: "past_like" });
    expect(counts(ctx)).toEqual([["作家X", 2, 0, 2]]);
    expect(counts(ctx, { includePastLike: true })).toEqual([["作家X", 3, 0, 3]]);
  });

  it("起点同士の線も数える（起点Aと起点Cが、起点Bを好き）", () => {
    const { ctx, a, b, c } = setup();
    link(ctx, a, b);
    link(ctx, c, b);
    expect(counts(ctx)).toEqual([["起点B", 2, 0, 2]]);
  });

  it("確認の数は、approved の線がある起点の人数。同じ起点の複数の線は1人と数える", () => {
    const { ctx, a, b, c, x } = setup();
    link(ctx, a, x, { status: "approved", quotes: ["A1（架空）", "A2（架空）"] });
    link(ctx, a, x, { polarity: "influenced_by" });
    link(ctx, b, x);
    link(ctx, c, x, { status: "approved" });
    expect(counts(ctx)).toEqual([["作家X", 3, 2, 5]]);
  });

  it("起点から外した人の線は数えない（線と根拠は残る）", () => {
    const { ctx, a, b, x } = setup();
    const kept = link(ctx, a, x);
    link(ctx, b, x);
    removeSeed(ctx, b);
    expect(counts(ctx)).toEqual([]);
    expect(ctx.repo.getEdge(kept)?.status).toBe("unverified");
  });

  it("並び順は重なりの数 → 確認の数 → 根拠の数 → 表示名", () => {
    const { ctx, a, b, c, x, y, z } = setup();
    link(ctx, a, z);
    link(ctx, b, z);
    link(ctx, a, y, { status: "approved" });
    link(ctx, b, y);
    link(ctx, a, x);
    link(ctx, b, x);
    link(ctx, c, x);
    expect(counts(ctx).map((r) => r[0])).toEqual(["作家X", "作家Y", "作家Z"]);
  });

  it("起点ごとの根拠に、引用・出典・作品名が付く", () => {
    const { ctx, a, b, x } = setup();
    const edgeA = link(ctx, a, x, { quotes: ["Aの引用（架空）"] });
    link(ctx, b, x);
    const [card] = listOverlaps(ctx.repo, OPTIONS);
    expect(card?.seeds[0]).toEqual({
      seedId: a,
      seedName: "起点A",
      edgeIds: [edgeA],
      approved: false,
      evidenceCount: 1,
      evidence: [
        {
          evidenceId: expect.stringMatching(/^evi_/),
          edgeId: edgeA,
          quote: "Aの引用（架空）",
          match: "exact",
          spanStart: 0,
          spanEnd: 8,
          startSec: null,
          attribution: "self",
          sourceDocId: expect.stringMatching(/^src_/),
          sourceUrl: `https://example.com/${edgeA}`,
          sourceTitle: "架空のインタビュー",
          workId: null,
          workTitle: "架空の作品",
        },
      ],
    });
  });
});

describe("棚のクエリ", () => {
  it("その起点の好きなものを、重なりの人数とほかの起点つきで返す", () => {
    const { ctx, a, b, x, y } = setup();
    link(ctx, a, x);
    link(ctx, b, x);
    link(ctx, a, y, { status: "approved" });
    link(ctx, a, y, { polarity: "dislikes" });
    expect(
      getShelf(ctx.repo, a, OPTIONS).map((s) => [
        s.creatorName,
        s.approved,
        s.overlapSeedCount,
        s.otherSeeds.map((o) => o.seedName),
        s.evidence.length,
      ]),
    ).toEqual([
      ["作家Y", true, 1, [], 1],
      ["作家X", false, 2, ["起点B"], 1],
    ]);
  });

  it("起点でない人の棚は空", () => {
    const { ctx, a, x, person } = setup();
    const notSeed = person("起点でない人");
    link(ctx, notSeed, x);
    link(ctx, a, x);
    expect(getShelf(ctx.repo, notSeed, OPTIONS)).toEqual([]);
  });
});
