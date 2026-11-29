// 完了条件4: 起点に別名（ソロプロジェクトの名義）を足すと、その名義で語られた名寄せ待ちの線がその起点に確定する
import { describe, expect, it } from "vitest";
import { addSeed, createLocalEntity } from "../../app/usecases/entities.ts";
import { getShelf, listOverlaps } from "../../app/usecases/overlaps.ts";
import { addAlias, resolvePendingEdge } from "../../app/usecases/pending.ts";
import { recordStatement } from "../../app/usecases/record-statement.ts";
import { rejectEdge } from "../../app/usecases/review.ts";
import { addSourceDoc, statement, type TestContext, testContext } from "./test-support.ts";

const OPTIONS = { includePastLike: false };

function setup() {
  const ctx = testContext();
  const seed = (displayName: string) =>
    addSeed(ctx, createLocalEntity(ctx, { displayName, kind: "person", lang: "ja" }).id).id;
  return { ctx, a: seed("架空の起点A"), b: seed("架空の起点B"), musician: seed("架空の歌手") };
}

function record(ctx: TestContext, subjectId: string, objectName: string, quote: string) {
  return recordStatement(ctx, {
    subjectId,
    sourceDocId: addSourceDoc(ctx, `https://example.com/${subjectId}/${quote.length}`),
    statement: statement(objectName, quote),
    lang: "ja",
  });
}

describe("addAlias", () => {
  it("ソロプロジェクトの名義を別名に足すと、その名義の名寄せ待ちの線が起点に確定し、重なりに出る", async () => {
    const { ctx, a, b, musician } = setup();
    // 「架空ソロ名義」はまだ誰の別名でもないので、名寄せ待ちになる
    await record(ctx, a, "架空ソロ名義", "架空ソロ名義の曲が好き（架空）");
    await record(ctx, b, "架空 ソロ名義", "架空ソロ名義をよく聴く（架空）");
    await record(ctx, a, "別の誰か", "別の誰かも好き（架空）");
    expect(ctx.repo.listPendingEdges()).toHaveLength(3);

    expect(await addAlias(ctx, musician, { name: "架空ソロ名義", lang: "ja" })).toEqual({
      resolvedEdges: 2,
    });
    expect(ctx.repo.listPendingEdges().map((e) => e.subjectId)).toEqual([a]);
    expect(listOverlaps(ctx.repo, OPTIONS).map((o) => [o.creatorId, o.seedCount])).toEqual([
      [musician, 2],
    ]);
    expect(getShelf(ctx.repo, a, OPTIONS).map((s) => [s.creatorId, s.edgeIds.length])).toEqual([
      [musician, 1],
    ]);
  });

  it("同じ相手への確定した線がすでにあれば、根拠をそちらにまとめ、名寄せ待ちの線を消す", async () => {
    const { ctx, a, musician } = setup();
    const resolved = await record(ctx, a, "架空の歌手", "架空の歌手が好き（架空）");
    await record(ctx, a, "架空ソロ名義", "架空ソロ名義の曲も好き（架空）");
    expect(await addAlias(ctx, musician, { name: "架空ソロ名義", lang: "ja" })).toEqual({
      resolvedEdges: 1,
    });
    if (resolved.kind !== "recorded") throw new Error("確定していません");
    expect(ctx.repo.listPendingEdges()).toEqual([]);
    expect(ctx.repo.listEvidence(resolved.edgeId).map((e) => e.objectNameRaw)).toEqual([
      "架空の歌手",
      "架空ソロ名義",
    ]);
  });

  it("却下した線と同じ引用だけなら、確定しても却下のまま", async () => {
    const { ctx, a, musician } = setup();
    const first = await record(ctx, a, "架空の歌手", "架空ソロ名義の曲が好き（架空）");
    if (first.kind !== "recorded") throw new Error("確定していません");
    rejectEdge(ctx, first.edgeId, "テスト");
    // 線を消して、同じ引用が名寄せ待ちとして戻ってきた場合
    for (const ev of ctx.repo.listEvidence(first.edgeId)) ctx.repo.deleteEvidence(ev.id);
    ctx.repo.deleteEdge(first.edgeId);
    const pending = await record(ctx, a, "架空ソロ名義", "架空ソロ名義の曲が好き（架空）");
    if (pending.kind !== "pending") throw new Error("名寄せ待ちになっていません");
    expect(await resolvePendingEdge(ctx, pending.edgeId, musician)).toEqual({
      kind: "resolved",
      edgeId: pending.edgeId,
      status: "rejected",
      mergedInto: false,
    });
  });

  it("本人自身の別名に一致する名寄せ待ちは、確定しない（自分を好き、は線にしない）", async () => {
    const { ctx, a } = setup();
    await record(ctx, a, "Aの別名義", "Aの別名義の話（架空）");
    expect(await addAlias(ctx, a, { name: "Aの別名義", lang: "ja" })).toEqual({ resolvedEdges: 0 });
    expect(ctx.repo.listPendingEdges()).toHaveLength(1);
  });

  it("名寄せ待ちでない線は確定できない", async () => {
    const { ctx, a, musician } = setup();
    const resolved = await record(ctx, a, "架空の歌手", "架空の歌手が好き（架空）");
    if (resolved.kind !== "recorded") throw new Error("確定していません");
    await expect(resolvePendingEdge(ctx, resolved.edgeId, musician)).rejects.toThrow(
      "名寄せ待ちではありません",
    );
  });
});
