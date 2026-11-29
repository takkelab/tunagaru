// 完了条件3: 作品の名寄せ。題名が同じでも作り手が違う候補は選ばない、映画は監督（P57）で絞る、
// 決まらなければ work_title_raw だけが残り、線は作られる
import { describe, expect, it } from "vitest";
import { addSeed, createLocalEntity } from "../../app/usecases/entities.ts";
import { recordStatement } from "../../app/usecases/record-statement.ts";
import { resolveWork } from "../../app/usecases/resolve-work.ts";
import {
  addSourceDoc,
  FILM,
  FILM_DIRECTOR,
  fakeWikidata,
  NOVEL,
  NOVELIST,
  statement,
  testContext,
  wd,
} from "./test-support.ts";

const author = wd("Q200", "架空の作家", { occupations: [NOVELIST] });
const director = wd("Q300", "架空の監督", { occupations: [FILM_DIRECTOR, NOVELIST] });

const wikidata = () =>
  fakeWikidata(
    [
      author,
      director,
      // 同じ題名で、作り手が違う小説
      wd("Q210", "架空の森", { instanceOf: [NOVEL], creators: [{ role: "author", qid: "Q999" }] }),
      wd("Q211", "架空の森", { instanceOf: [NOVEL], creators: [{ role: "author", qid: "Q200" }] }),
      // 架空の監督が原作を書き、別の人が監督した映画と、架空の監督が監督した映画
      wd("Q310", "架空の海", { instanceOf: [FILM], creators: [{ role: "author", qid: "Q300" }] }),
      wd("Q311", "架空の海", {
        instanceOf: [FILM],
        creators: [
          { role: "director", qid: "Q300" },
          { role: "director", qid: "Q998" },
        ],
      }),
    ],
    {
      架空の作家: ["Q200"],
      架空の監督: ["Q300"],
      架空の森: ["Q210", "Q211"],
      架空の海: ["Q310", "Q311"],
      架空の空: [],
    },
  );

async function setup() {
  const ctx = testContext(wikidata());
  const seed = addSeed(
    ctx,
    createLocalEntity(ctx, { displayName: "架空の起点", kind: "person", lang: "ja" }).id,
  );
  return { ctx, seedId: seed.id, doc: addSourceDoc(ctx) };
}

describe("作品の名寄せ", () => {
  it("題名が同じでも、作り手が違う候補は選ばない", async () => {
    const { ctx, seedId, doc } = await setup();
    const outcome = await recordStatement(ctx, {
      subjectId: seedId,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家の『架空の森』が好き（架空）", {
        workTitle: "架空の森",
      }),
      lang: "ja",
    });
    expect(outcome).toMatchObject({ kind: "recorded", status: "unverified" });
    if (outcome.kind !== "recorded") throw new Error("確定していません");
    expect(ctx.repo.getWork(outcome.workId ?? "")).toEqual({
      id: outcome.workId,
      title: "架空の森",
      wikidataQid: "Q211",
      createdAt: "2026-11-29T00:00:00.000Z",
    });
    expect(ctx.repo.listWorksByCreator(outcome.objectId).map((w) => w.wikidataQid)).toEqual([
      "Q211",
    ]);
  });

  it("映画は監督（P57）で絞る（原作者としての映画は選ばない）", async () => {
    const { ctx, seedId, doc } = await setup();
    const outcome = await recordStatement(ctx, {
      subjectId: seedId,
      sourceDocId: doc,
      statement: statement("架空の監督", "架空の監督の『架空の海』を何度も観た（架空）", {
        workTitle: "架空の海",
      }),
      lang: "ja",
    });
    if (outcome.kind !== "recorded") throw new Error("確定していません");
    expect(ctx.repo.getWork(outcome.workId ?? "")?.wikidataQid).toBe("Q311");
  });

  it("決まらなければ、作品のない根拠として work_title_raw だけを残し、線は作る", async () => {
    const { ctx, seedId, doc } = await setup();
    const outcome = await recordStatement(ctx, {
      subjectId: seedId,
      sourceDocId: doc,
      statement: statement("架空の作家", "架空の作家の『架空の空』が好き（架空）", {
        workTitle: "架空の空",
      }),
      lang: "ja",
    });
    expect(outcome).toMatchObject({ kind: "recorded", status: "unverified", workId: null });
    if (outcome.kind !== "recorded") throw new Error("確定していません");
    expect(ctx.repo.listEvidence(outcome.edgeId).map((e) => [e.workId, e.workTitleRaw])).toEqual([
      [null, "架空の空"],
    ]);
  });

  it("ローカルにその作り手の同じ題名の作品があれば、Wikidata を呼ばずに使う", async () => {
    const { ctx } = await setup();
    const first = await resolveWork(ctx, (await localCreator(ctx)).id, "『架空の森』");
    ctx.wikidata.calls.length = 0;
    const second = await resolveWork(ctx, (await localCreator(ctx)).id, "架空の森");
    expect(first).toMatchObject({ kind: "resolved", via: "wikidata" });
    expect(second).toEqual({
      kind: "resolved",
      workId: first.kind === "resolved" ? first.workId : "",
      via: "local",
    });
    expect(ctx.wikidata.calls).toEqual([]);
  });

  it.each([
    ["QID のない作り手", "no_qid"],
    ["Wikidata に接続できない", "wikidata_unavailable"],
  ] as const)("%s → 決まらない（%s）", async (_, reason) => {
    const ctx = testContext(fakeWikidata([], {}, { unavailable: reason !== "no_qid" }));
    const creator =
      reason === "no_qid"
        ? createLocalEntity(ctx, { displayName: "QIDなし", kind: "person", lang: "ja" })
        : (() => {
            const e = createLocalEntity(ctx, {
              displayName: "QIDあり",
              kind: "person",
              lang: "ja",
            });
            ctx.db.$client.prepare("update entity set wikidata_qid = 'Q1' where id = ?").run(e.id);
            return e;
          })();
    expect(await resolveWork(ctx, creator.id, "何か")).toEqual({ kind: "unresolved", reason });
  });
});

/** 架空の作家（Q200）のローカルの主体 */
async function localCreator(ctx: ReturnType<typeof testContext>) {
  const { resolveEntityName } = await import("../../app/usecases/resolve-entity.ts");
  const r = await resolveEntityName(ctx, "架空の作家");
  if (r.kind !== "resolved") throw new Error("作家が決まりません");
  const entity = ctx.repo.getEntity(r.entityId);
  if (!entity) throw new Error("作家がいません");
  return entity;
}
