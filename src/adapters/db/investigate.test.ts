// 調査パイプラインを実際の SQLite で通す（新しい repo の SQL が、app のテストのフェイクと同じに振る舞うことを確かめる）。
// 人物・本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  fakeLlm,
  fakePages,
  fakeWikidata,
  NOVELIST,
  testDeps,
  wd,
} from "../../app/__tests__/fakes.ts";
import { budgetStatus } from "../../app/usecases/budget.ts";
import { addSeed, ensureEntityFromWikidata } from "../../app/usecases/entities.ts";
import type { InvestigationDeps } from "../../app/usecases/investigate.ts";
import { InvestigationQueue } from "../../app/usecases/job-queue.ts";
import { listOverlaps } from "../../app/usecases/overlaps.ts";
import { openMigratedDb } from "./open.ts";
import { sqliteRepo } from "./repo.ts";

const URL_A = "https://example.com/a";
const BODY_A = "森野：川辺みどりさんの小説が、ずっと好きです。";
const BODY_B = "灰谷：川辺みどりさんに影響を受けました。";

function setup() {
  const base = testDeps({
    llm: fakeLlm((req) => [
      {
        subject_name: req.user.includes("森野") ? "森野" : "灰谷",
        object_name: "川辺みどり",
        polarity: req.user.includes("森野") ? "likes" : "influenced_by",
        attribution: "self",
        quote: req.user.includes("森野")
          ? "川辺みどりさんの小説が、ずっと好きです"
          : "川辺みどりさんに影響を受けました",
        work_title: null,
        translation: null,
      },
    ]),
    pages: fakePages({ [URL_A]: { title: "架空の記事", text: BODY_A } }),
    wikidata: fakeWikidata([wd("Q900010", "川辺みどり", { occupations: [NOVELIST] })], {
      川辺みどり: ["Q900010"],
    }),
  });
  const deps: InvestigationDeps & { llm: typeof base.llm } = {
    ...base,
    repo: sqliteRepo(openMigratedDb(":memory:")),
  };
  const a = addSeed(deps, ensureEntityFromWikidata(deps, wd("Q900001", "森野しずく")).id);
  const b = addSeed(deps, ensureEntityFromWikidata(deps, wd("Q900002", "灰谷ルカ")).id);
  return { deps, a, b, queue: new InvestigationQueue(deps) };
}

describe("調査パイプライン（SQLite）", () => {
  it("2人の記事から重なりが出て、同じ本文の2回目はキャッシュを使い、費用は当月に数える", async () => {
    const { deps, a, b, queue } = setup();
    queue.submit({ entityId: a.id, sources: [{ kind: "url", url: URL_A }] });
    queue.submit({ entityId: b.id, sources: [{ kind: "paste", text: BODY_B }] });
    queue.submit({ entityId: a.id, sources: [{ kind: "url", url: URL_A }] });
    const summaries = await queue.drain();

    expect(summaries.map((s) => s.state)).toEqual(["done", "done", "done"]);
    expect(summaries.map((s) => s.sources[0]?.kind)).toEqual(["extracted", "extracted", "cached"]);
    expect(deps.llm.calls).toHaveLength(2);
    expect(deps.repo.listJobsByState("done")).toHaveLength(3);
    expect(deps.repo.listCostsByJob(summaries[0]?.jobId ?? "")).toHaveLength(1);
    expect(budgetStatus(deps)).toMatchObject({ month: "2026-11", settledUsd: 0.002 });

    const [overlap] = listOverlaps(deps.repo, { includePastLike: false });
    expect(overlap).toMatchObject({ creatorName: "川辺みどり", seedCount: 2 });
    const spans = overlap?.seeds.map((s) => s.evidence.map((e) => [e.spanStart, e.spanEnd]));
    const span = (body: string, quote: string) => [
      body.indexOf(quote),
      body.indexOf(quote) + quote.length,
    ];
    expect(spans).toEqual([
      [span(BODY_A, "川辺みどりさんの小説が、ずっと好きです")],
      [span(BODY_B, "川辺みどりさんに影響を受けました")],
    ]);
  });
});
