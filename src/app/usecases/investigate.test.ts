// 調査パイプラインと予算のテスト（docs/spec/process.md ステップ5 の完了条件1）。
// repo はメモリ上のフェイク、LLM は決まった値を返すフェイク。人物・作品・本文はすべて架空
import { describe, expect, it } from "vitest";
import type { ExtractedStatement } from "../../domain/statement.ts";
import {
  fakeLlm,
  fakePages,
  fakeWikidata,
  MUSICIAN,
  NOVELIST,
  type TestDeps,
  testDeps,
  wd,
} from "../__tests__/fakes.ts";
import type { StructuredRequest } from "../ports/llm.ts";
import { budgetStatus } from "./budget.ts";
import { addSeed, ensureEntityFromWikidata } from "./entities.ts";
import { InvestigationQueue } from "./job-queue.ts";
import { getShelf, listOverlaps } from "./overlaps.ts";
import type { InvestigationSource } from "./sources.ts";

const URL_A = "https://example.com/interview-morino";
const ARTICLE_A = [
  "これは架空のインタビューです。",
  "森野：高校生のころ、川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました。",
  "森野：黒田トオルさんの小説は、正直に言うと苦手です。",
  "森野：よく言われますが、黒田トオルさんの影響は受けていません。",
].join("\n");
const ARTICLE_B = [
  "これは架空の対談です。",
  "灰谷：川辺みどりさんの本は、昔からずっと好きで読んでいます。",
  "灰谷：黒田トオルさんの作品は、どうも苦手なんです。",
].join("\n");

/** 架空の対談。森野と灰谷のほかに、聞き手も「好き」を語っている */
const DIALOGUE = [
  "これは架空の鼎談です。",
  "森野：高校生のころ、川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました。",
  "灰谷：川辺みどりさんの本は、昔からずっと好きで読んでいます。",
  "聞き手：わたしも、白石港さんの曲が大好きです。",
].join("\n");

/** 話者の印（「森野：」など）→ その話者の発言（LLM は記事の全員の発言を返す） */
const QUOTES: Record<string, ExtractedStatement[]> = {
  "森野：": [
    st(
      "森野しずく",
      "川辺みどり",
      "川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました",
      "夜の温室",
    ),
    st("森野", "黒田トオル", "黒田トオルさんの小説は、正直に言うと苦手です", null, "dislikes"),
    st("森野さん", "黒田トオル", "黒田トオルさんの影響は受けていません", null, "denies_influence"),
  ],
  "灰谷：": [
    st("灰谷", "川辺みどり", "川辺みどりさんの本は、昔からずっと好きで読んでいます", null),
    st("灰谷ルカ", "黒田トオル", "黒田トオルさんの作品は、どうも苦手なんです", null, "dislikes"),
  ],
  "聞き手：": [st("聞き手", "白石港", "白石港さんの曲が大好きです", null)],
};

function st(
  subject: string,
  object: string,
  quote: string,
  work: string | null,
  polarity: ExtractedStatement["polarity"] = "likes",
): ExtractedStatement {
  return {
    subject_name: subject,
    object_name: object,
    polarity,
    attribution: "self",
    quote,
    work_title: work,
    translation: null,
  };
}

/** 本文に出てくる話者の発言を、すべて返す */
const byArticle = (request: StructuredRequest) =>
  Object.entries(QUOTES).flatMap(([mark, quotes]) => (request.user.includes(mark) ? quotes : []));

const WIKIDATA = fakeWikidata(
  [
    wd("Q900010", "川辺みどり", { occupations: [NOVELIST] }),
    wd("Q900011", "黒田トオル", { occupations: [NOVELIST] }),
    wd("Q900012", "白石港", { occupations: [MUSICIAN] }),
  ],
  { 川辺みどり: ["Q900010"], 黒田トオル: ["Q900011"], 白石港: ["Q900012"] },
);

function setup(parts: Parameters<typeof testDeps>[0] = {}) {
  const deps = testDeps({
    llm: fakeLlm(byArticle),
    pages: fakePages({ [URL_A]: { title: "架空のインタビュー", text: ARTICLE_A } }),
    wikidata: WIKIDATA,
    ...parts,
  });
  const morino = addSeed(deps, ensureEntityFromWikidata(deps, wd("Q900001", "森野しずく")).id);
  const haitani = addSeed(deps, ensureEntityFromWikidata(deps, wd("Q900002", "灰谷ルカ")).id);
  return { deps, morino, haitani, queue: new InvestigationQueue(deps) };
}

async function investigate(
  deps: TestDeps,
  queue: InvestigationQueue,
  entityId: string,
  sources: InvestigationSource[],
) {
  const job = queue.submit({ entityId, sources });
  await queue.drain();
  const summary = queue.result(job.id);
  if (!summary) throw new Error("ジョブが実行されていません");
  return { summary, job: deps.repo.getJob(job.id), costs: deps.repo.listCostsByJob(job.id) };
}

const OPTIONS = { includePastLike: false };

describe("調査パイプライン", () => {
  it("同じ本文を2回調査しても、LLMのポートの呼び出しは1回で、根拠も重ならない", async () => {
    const { deps, morino, queue } = setup();
    const first = await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    const second = await investigate(deps, queue, morino.id, [
      { kind: "paste", text: ARTICLE_A, url: URL_A },
    ]);

    expect(deps.llm.calls).toHaveLength(1);
    expect(first.summary.sources[0]).toMatchObject({ kind: "extracted", recorded: 3 });
    expect(second.summary.sources[0]).toMatchObject({
      kind: "cached",
      recorded: 0,
      duplicates: 3,
      costUsd: 0,
    });
    expect(second.costs).toEqual([]);
    expect(deps.repo.state().evidence).toHaveLength(3);
  });

  it("同じURLは、30日以内なら取り直さない", async () => {
    const { deps, morino, queue } = setup();
    await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    deps.clock.set("2026-12-20T00:00:00.000Z");
    await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    expect(deps.pages.calls).toEqual([URL_A]);
    deps.clock.set("2027-01-05T00:00:00.000Z");
    await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    expect(deps.pages.calls).toEqual([URL_A, URL_A]);
    expect(deps.llm.calls).toHaveLength(1);
  });

  it("予算の残りが見積もりより少なければ、ジョブは budget_exceeded になり、LLMは呼ばれない", async () => {
    const { deps, morino, queue } = setup();
    // 当月にほぼ上限まで使っている（残り0.01円）。先月の費用は数えない
    deps.repo.insertCost({
      id: "cst_prev",
      jobId: null,
      runId: null,
      kind: "llm",
      usd: 100,
      state: "settled",
      createdAt: "2026-10-31T14:00:00.000Z",
    });
    deps.repo.insertCost({
      id: "cst_now",
      jobId: null,
      runId: null,
      kind: "llm",
      usd: 499.99 / 150,
      state: "settled",
      createdAt: "2026-11-01T00:00:00.000Z",
    });

    const { summary, job } = await investigate(deps, queue, morino.id, [
      { kind: "url", url: URL_A },
    ]);
    expect(deps.llm.calls).toEqual([]);
    expect(summary.state).toBe("budget_exceeded");
    expect(job?.state).toBe("budget_exceeded");
    expect(job?.estimateUsd).toBeGreaterThan(0);
    expect(job?.error).toMatch(/^今月の残額は0\.01円です（見積もり\d+\.\d\d円）$/);
    expect(deps.repo.state().edges).toEqual([]);
  });

  it("先月の使用額は数えない（当月は東京時間で区切る）", async () => {
    const { deps, morino, queue } = setup();
    deps.repo.insertCost({
      id: "cst_prev",
      jobId: null,
      runId: null,
      kind: "llm",
      usd: 100,
      state: "settled",
      createdAt: "2026-10-31T14:59:59.999Z",
    });
    const { summary } = await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    expect(summary.state).toBe("done");
    expect(budgetStatus(deps)).toMatchObject({
      month: "2026-11",
      settledUsd: 0.001,
      remainingYen: 500 - 0.15,
    });
  });

  it("dislikes／denies_influence の線は保存するが、重なりと棚に出ない", async () => {
    const { deps, morino, haitani, queue } = setup();
    await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    await investigate(deps, queue, haitani.id, [{ kind: "paste", text: ARTICLE_B }]);

    const kuroda = deps.repo.findEntityByQid("Q900011");
    const disliked = deps.repo.state().edges.filter((e) => e.objectId === kuroda?.id);
    expect(disliked.map((e) => e.polarity).sort()).toEqual([
      "denies_influence",
      "dislikes",
      "dislikes",
    ]);
    expect(listOverlaps(deps.repo, OPTIONS).map((o) => o.creatorName)).toEqual(["川辺みどり"]);
    for (const seed of [morino, haitani]) {
      expect(getShelf(deps.repo, seed.id, OPTIONS).map((e) => e.creatorName)).toEqual([
        "川辺みどり",
      ]);
    }
  });

  it("失敗したジョブでも、それまでの実費が記録される", async () => {
    let n = 0;
    const llm = fakeLlm((request) => {
      n++;
      if (n === 2) return null; // 出力が上限で切れた（課金はされる）
      if (n === 3) return new Error("接続が切れました");
      return byArticle(request);
    });
    const { deps, morino, queue } = setup({ llm });
    const { summary, job, costs } = await investigate(deps, queue, morino.id, [
      { kind: "url", url: URL_A },
      { kind: "paste", text: ARTICLE_B, label: "切れる記事" },
      { kind: "paste", text: `${ARTICLE_B}\n（別の版）`, label: "落ちる記事" },
    ]);

    expect(summary.state).toBe("failed");
    expect(job?.state).toBe("failed");
    expect(job?.error).toContain("切れる記事: truncated");
    expect(job?.error).toContain("落ちる記事: 接続が切れました");
    expect(costs.map((c) => ({ usd: c.usd, state: c.state, withRun: c.runId !== null }))).toEqual([
      { usd: 0.001, state: "settled", withRun: true },
      { usd: 0.001, state: "settled", withRun: false },
    ]);
    // 成功した出典の「好き」は残る
    expect(deps.repo.state().edges).toHaveLength(3);
  });

  it("記事が取れない出典は失敗として記録し、ほかの出典は続ける", async () => {
    const { deps, morino, queue } = setup();
    const { summary } = await investigate(deps, queue, morino.id, [
      { kind: "url", url: "https://example.com/missing" },
      { kind: "url", url: URL_A },
    ]);
    expect(summary.state).toBe("failed");
    expect(summary.sources.map((s) => s.kind)).toEqual(["failed", "extracted"]);
    expect(summary.error).toContain("https://example.com/missing: 記事を取れませんでした");
  });

  it("対談では、調べた起点の発言だけを保存し、相手と聞き手の「好き」は混ぜない", async () => {
    const { deps, morino, haitani, queue } = setup();
    const first = await investigate(deps, queue, morino.id, [
      { kind: "paste", text: DIALOGUE, label: "架空の鼎談" },
    ]);
    expect(first.summary.sources[0]).toMatchObject({
      kind: "extracted",
      recorded: 1,
      otherSpeakers: 2,
    });
    // 森野だけを調べた時点では、灰谷と聞き手の「好き」は線にならず、重なりもできない
    expect(getShelf(deps.repo, morino.id, OPTIONS).map((e) => e.creatorName)).toEqual([
      "川辺みどり",
    ]);
    expect(getShelf(deps.repo, haitani.id, OPTIONS)).toEqual([]);
    expect(listOverlaps(deps.repo, OPTIONS)).toEqual([]);
    expect(deps.repo.findEntityByQid("Q900012")).toBeNull();

    // 同じ記事で灰谷を調べると、キャッシュの出力を灰谷の発言に絞り直す（LLM は呼ばない）
    const second = await investigate(deps, queue, haitani.id, [
      { kind: "paste", text: DIALOGUE, label: "架空の鼎談" },
    ]);
    expect(deps.llm.calls).toHaveLength(1);
    expect(second.summary.sources[0]).toMatchObject({
      kind: "cached",
      recorded: 1,
      otherSpeakers: 2,
    });
    const [overlap] = listOverlaps(deps.repo, OPTIONS);
    expect(overlap?.seeds.map((s) => [s.seedName, s.evidence.map((e) => e.quote)])).toEqual([
      ["森野しずく", ["川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました"]],
      ["灰谷ルカ", ["川辺みどりさんの本は、昔からずっと好きで読んでいます"]],
    ]);
  });

  it("受け入れテスト（架空のデータ）: 2人の起点に1つずつ記事を入れると、架空の作家が2人の重なりとして出る", async () => {
    const { deps, morino, haitani, queue } = setup();
    await investigate(deps, queue, morino.id, [{ kind: "url", url: URL_A }]);
    await investigate(deps, queue, haitani.id, [
      { kind: "paste", text: ARTICLE_B, label: "架空の対談" },
    ]);

    const [overlap, ...rest] = listOverlaps(deps.repo, OPTIONS);
    expect(rest).toEqual([]);
    expect(overlap).toMatchObject({
      creatorName: "川辺みどり",
      seedCount: 2,
      approvedSeedCount: 0,
    });
    const bodies: Record<string, string> = { [morino.id]: ARTICLE_A, [haitani.id]: ARTICLE_B };
    for (const seed of overlap?.seeds ?? []) {
      const [evidence] = seed.evidence;
      if (!evidence) throw new Error("根拠がありません");
      const body = bodies[seed.seedId] ?? "";
      expect(evidence.spanEnd).toBeGreaterThan(evidence.spanStart);
      expect(body.slice(evidence.spanStart, evidence.spanEnd)).toBe(evidence.quote);
    }
    expect(overlap?.seeds.map((s) => s.evidence[0]?.workTitle)).toEqual(["夜の温室", null]);
  });
});

describe("ジョブのキュー", () => {
  it("queued のジョブを古い順に1つずつ実行し、実行中の drain は同じ実行を待つ", async () => {
    const { deps, morino, haitani, queue } = setup();
    const a = queue.submit({ entityId: morino.id, sources: [{ kind: "url", url: URL_A }] });
    const b = queue.submit({ entityId: haitani.id, sources: [{ kind: "paste", text: ARTICLE_B }] });
    const [first, second] = [queue.drain(), queue.drain()];
    expect(first).toBe(second);
    expect((await first).map((s) => s.jobId)).toEqual([a.id, b.id]);
    expect(deps.repo.listJobsByState("done").map((j) => j.id)).toEqual([a.id, b.id]);
  });

  it("貼り付けの本文はジョブに入れず、ファイルに保存する", () => {
    const { deps, morino, queue } = setup();
    const job = queue.submit({
      entityId: morino.id,
      sources: [{ kind: "paste", text: ARTICLE_B }],
    });
    expect(job.sourcesJson).not.toContain("灰谷");
    expect([...deps.texts.files.values()]).toEqual([ARTICLE_B]);
  });

  it("running のまま残ったジョブは、起動時に failed にする", () => {
    const { deps, morino, queue } = setup();
    const job = queue.submit({ entityId: morino.id, sources: [{ kind: "url", url: URL_A }] });
    deps.repo.updateJob(job.id, { state: "running" });
    expect(queue.recoverInterrupted()).toBe(1);
    expect(deps.repo.getJob(job.id)?.state).toBe("failed");
  });
});
