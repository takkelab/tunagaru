// 完了条件5: 却下の維持。同じ引用では rejected のまま、新しい引用では unverified に戻る
import { describe, expect, it } from "vitest";
import { addSeed, createLocalEntity } from "../../app/usecases/entities.ts";
import { recordStatement } from "../../app/usecases/record-statement.ts";
import { approveEdge, rejectEdge } from "../../app/usecases/review.ts";
import { addSourceDoc, statement, testContext } from "./test-support.ts";

function setup() {
  const ctx = testContext();
  const local = (displayName: string) =>
    createLocalEntity(ctx, { displayName, kind: "person", lang: "ja" }).id;
  const seed = addSeed(ctx, local("架空の起点")).id;
  local("架空の作家");
  return { ctx, seed };
}

describe("却下の維持", () => {
  it("同じ引用で再抽出されても rejected のまま。根拠は重ねない", async () => {
    const { ctx, seed } = setup();
    const doc = addSourceDoc(ctx);
    const input = {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家が好き（架空）"),
      lang: "ja",
    };
    const first = await recordStatement(ctx, input);
    if (first.kind !== "recorded") throw new Error("確定していません");
    rejectEdge(ctx, first.edgeId, "勘違い");

    expect(await recordStatement(ctx, input)).toMatchObject({
      kind: "recorded",
      edgeId: first.edgeId,
      status: "rejected",
      duplicate: true,
    });
    // 別の記事に同じ引用があっても（quote_hash が同じなら）却下のまま
    expect(
      await recordStatement(ctx, {
        ...input,
        sourceDocId: addSourceDoc(ctx, "https://example.com/2"),
      }),
    ).toMatchObject({ status: "rejected", duplicate: false });
    expect(ctx.repo.getEdge(first.edgeId)?.status).toBe("rejected");
  });

  it("新しい引用の根拠が見つかれば unverified に戻す", async () => {
    const { ctx, seed } = setup();
    const doc = addSourceDoc(ctx);
    const first = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家が好き（架空）"),
      lang: "ja",
    });
    if (first.kind !== "recorded") throw new Error("確定していません");
    rejectEdge(ctx, first.edgeId);

    const again = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家の新作も読んだ（架空）"),
      lang: "ja",
    });
    expect(again).toMatchObject({ edgeId: first.edgeId, status: "unverified", duplicate: false });
    expect(ctx.repo.getEdge(first.edgeId)?.status).toBe("unverified");
    expect(ctx.repo.listEvidence(first.edgeId)).toHaveLength(2);
  });

  it("確認済みの線は、新しい根拠が増えても確認済みのまま", async () => {
    const { ctx, seed } = setup();
    const doc = addSourceDoc(ctx);
    const first = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家が好き（架空）"),
      lang: "ja",
    });
    if (first.kind !== "recorded") throw new Error("確定していません");
    approveEdge(ctx, first.edgeId);
    const again = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家は特別（架空）"),
      lang: "ja",
    });
    expect(again).toMatchObject({ status: "approved" });
  });

  it("却下の記録は、根拠ごとに主体・相手・引用のハッシュで残る", async () => {
    const { ctx, seed } = setup();
    const doc = addSourceDoc(ctx);
    const first = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家が好き（架空）"),
      lang: "ja",
    });
    if (first.kind !== "recorded") throw new Error("確定していません");
    rejectEdge(ctx, first.edgeId, "理由");
    rejectEdge(ctx, first.edgeId, "2回目");
    const rows = ctx.db.$client.prepare("select * from rejection_key").all();
    expect(rows).toEqual([
      {
        subject_id: seed,
        object_id: first.objectId,
        quote_hash: ctx.repo.listEvidence(first.edgeId)[0]?.quoteHash,
        reason: "理由",
        created_at: "2026-11-29T00:00:00.000Z",
      },
    ]);
  });

  it("名寄せ待ちの線は、確認も却下もできない", async () => {
    const { ctx, seed } = setup();
    const pending = await recordStatement(ctx, {
      subjectId: seed,
      sourceDocId: addSourceDoc(ctx),
      statement: statement("知らない人", "知らない人が好き（架空）"),
      lang: "ja",
    });
    if (pending.kind !== "pending") throw new Error("名寄せ待ちになっていません");
    expect(() => approveEdge(ctx, pending.edgeId)).toThrow("名寄せ待ち");
    expect(() => rejectEdge(ctx, pending.edgeId)).toThrow("名寄せ待ち");
    expect(() => approveEdge(ctx, "edg_none")).toThrow("ありません");
  });

  it("本人自身を相手にした発言は線にしない", async () => {
    const { ctx, seed } = setup();
    expect(
      await recordStatement(ctx, {
        subjectId: seed,
        sourceDocId: addSourceDoc(ctx),
        statement: statement("架空の起点", "架空の起点は自分が好き（架空）"),
        lang: "ja",
      }),
    ).toEqual({ kind: "skipped_self" });
  });
});
