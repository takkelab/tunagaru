// 完了条件2: 同名の候補が複数ある線は pending_resolution になり、重なりと棚に含まれない。
// あわせて、別名での確定と、Wikidata の職業による絞り込みを確かめる
import { describe, expect, it } from "vitest";
import {
  addSeed,
  createLocalEntity,
  ensureEntityFromWikidata,
} from "../../app/usecases/entities.ts";
import { getShelf, listOverlaps } from "../../app/usecases/overlaps.ts";
import { recordStatement } from "../../app/usecases/record-statement.ts";
import { resolveEntityName } from "../../app/usecases/resolve-entity.ts";
import {
  ACTOR,
  addSourceDoc,
  fakeWikidata,
  NOVELIST,
  statement,
  type TestContext,
  testContext,
  wd,
} from "./test-support.ts";

const OPTIONS = { includePastLike: false };

function seeds(ctx: TestContext) {
  const local = (displayName: string) =>
    addSeed(ctx, createLocalEntity(ctx, { displayName, kind: "person", lang: "ja" }).id).id;
  return { a: local("架空の起点A"), b: local("架空の起点B") };
}

describe("resolveEntityName", () => {
  it("ローカルの別名で1件に決まれば、Wikidata を呼ばずに確定する（表記揺れはそろえる）", async () => {
    const ctx = testContext();
    const local = createLocalEntity(ctx, { displayName: "架空 太郎", kind: "person", lang: "ja" });
    expect(await resolveEntityName(ctx, "架空太郎")).toEqual({
      kind: "resolved",
      entityId: local.id,
      via: "alias",
    });
    expect(ctx.wikidata.calls).toEqual([]);
  });

  it("Wikidata の候補を職業で絞って1件に決まれば、主体を作って確定し、名前を別名にする", async () => {
    const novelist = wd("Q100", "架空の作家", { occupations: [NOVELIST] });
    const actor = wd("Q101", "架空の作家", { occupations: [ACTOR] });
    const ctx = testContext(fakeWikidata([novelist, actor], { 架空の作家さん: ["Q101", "Q100"] }));
    const result = await resolveEntityName(ctx, "架空の作家さん");
    expect(result).toEqual({ kind: "resolved", entityId: "ent_0001", via: "wikidata" });
    expect(ctx.repo.getEntity("ent_0001")).toEqual({
      id: "ent_0001",
      kind: "person",
      wikidataQid: "Q100",
      displayName: "架空の作家",
      description: null,
      seedAt: null,
      redirectTo: null,
      createdAt: "2026-11-29T00:00:00.000Z",
    });
    expect(ctx.repo.listAliases("ent_0001")).toEqual([
      { name: "架空の作家", lang: "ja" },
      { name: "架空の作家", lang: "und" },
      { name: "架空の作家さん", lang: "ja" },
    ]);
    // 2回目はローカルの別名で決まる
    ctx.wikidata.calls.length = 0;
    expect(await resolveEntityName(ctx, "架空の作家さん")).toMatchObject({ via: "alias" });
    expect(ctx.wikidata.calls).toEqual([]);
  });

  it("同じ QID の主体がローカルにあれば、新しく作らない", async () => {
    const novelist = wd("Q100", "架空の作家", { occupations: [NOVELIST] });
    const ctx = testContext(fakeWikidata([novelist], { 別表記: ["Q100"] }));
    const existing = ensureEntityFromWikidata(ctx, novelist);
    expect(await resolveEntityName(ctx, "別表記")).toEqual({
      kind: "resolved",
      entityId: existing.id,
      via: "wikidata",
    });
  });

  it.each([
    ["作り手の同名候補が2人", { 同名: ["Q100", "Q102"] }, "ambiguous", ["Q100", "Q102"]],
    ["作り手らしい候補がない", { 同名: ["Q101"] }, "not_found", ["Q101"]],
    ["候補がない", {}, "not_found", []],
  ] as const)("%s → 名寄せ待ち（%s）", async (_, search, reason, qids) => {
    const ctx = testContext(
      fakeWikidata(
        [
          wd("Q100", "同名", { occupations: [NOVELIST] }),
          wd("Q101", "同名", { occupations: [ACTOR] }),
          wd("Q102", "同名", { occupations: [NOVELIST] }),
        ],
        search,
      ),
    );
    const result = await resolveEntityName(ctx, "同名");
    expect(result).toMatchObject({ kind: "pending", reason });
    expect(result.kind === "pending" && result.candidates.map((c) => c.qid)).toEqual(qids);
  });

  it("Wikidata に接続できなければ、名寄せ待ちにする（調査は止めない）", async () => {
    const ctx = testContext(fakeWikidata([], {}, { unavailable: true }));
    expect(await resolveEntityName(ctx, "誰か")).toEqual({
      kind: "pending",
      reason: "wikidata_unavailable",
      candidates: [],
    });
  });
});

describe("同名候補の線", () => {
  it("候補が複数ある線は pending_resolution になり、重なりと棚のクエリに含まれない", async () => {
    const ctx = testContext(
      fakeWikidata(
        [
          wd("Q100", "同名の作家", { occupations: [NOVELIST] }),
          wd("Q102", "同名の作家", { occupations: [NOVELIST] }),
        ],
        { 同名の作家: ["Q100", "Q102"] },
      ),
    );
    const { a, b } = seeds(ctx);
    const doc = addSourceDoc(ctx);
    const first = await recordStatement(ctx, {
      subjectId: a,
      sourceDocId: doc,
      statement: statement("同名の作家", "同名の作家の小説が好きです（架空）"),
      lang: "ja",
    });
    await recordStatement(ctx, {
      subjectId: b,
      sourceDocId: doc,
      statement: statement("同名の作家", "同名の作家をずっと読んでいます（架空）"),
      lang: "ja",
    });
    expect(first).toMatchObject({ kind: "pending" });
    expect(ctx.repo.listPendingEdges().map((e) => [e.subjectId, e.objectId, e.status])).toEqual([
      [a, null, "pending_resolution"],
      [b, null, "pending_resolution"],
    ]);
    expect(listOverlaps(ctx.repo, OPTIONS)).toEqual([]);
    expect(getShelf(ctx.repo, a, OPTIONS)).toEqual([]);
    expect(getShelf(ctx.repo, b, OPTIONS)).toEqual([]);
  });

  it("同じ名前の名寄せ待ちは、1本の線に根拠をまとめる（同じ引用は重ねない）", async () => {
    const ctx = testContext();
    const { a } = seeds(ctx);
    const doc = addSourceDoc(ctx);
    const record = (name: string, quote: string) =>
      recordStatement(ctx, {
        subjectId: a,
        sourceDocId: doc,
        statement: statement(name, quote),
        lang: "ja",
      });
    const one = await record("不明な人", "不明な人が好き（架空）");
    const two = await record("不明な 人", "不明な人をよく聴く（架空）");
    const again = await record("不明な人", "不明な人が好き（架空）");
    expect(one.kind === "pending" && two.kind === "pending" && one.edgeId === two.edgeId).toBe(
      true,
    );
    expect(again).toMatchObject({ kind: "pending", duplicate: true });
    expect(ctx.repo.listEvidence(ctx.repo.listPendingEdges()[0]?.id ?? "")).toHaveLength(2);
  });
});
