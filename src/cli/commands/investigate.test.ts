// pnpm cli investigate・seed・budget・overlaps の出力をスナップショットで固定する（docs/spec/process.md ステップ5 の完了条件2・3）。
// repo・LLM・Wikidata・記事の取得はフェイク。人物と本文はすべて架空
import { describe, expect, it } from "vitest";
import {
  fakeLlm,
  fakePages,
  fakeWikidata,
  HUMAN,
  NOVELIST,
  type TestDeps,
  testDeps,
  wd,
} from "../../app/__tests__/fakes.ts";
import { runBudgetCommand } from "./budget.ts";
import {
  type InvestigateCommandDeps,
  parseInvestigateArgs,
  runInvestigateCommand,
} from "./investigate.ts";
import { runOverlapsCommand } from "./overlaps.ts";
import { runSeedCommand } from "./seed.ts";

const URL_A = "https://example.com/interview-morino";
const ARTICLE_A =
  "これは架空のインタビューです。\n森野：川辺みどりさんの『夜の温室』は、いちばん好きな小説です。";
const ARTICLE_B = "これは架空の対談です。\n灰谷：川辺みどりさんの本が、昔から好きです。";

const PEOPLE = [
  wd("Q900001", "森野しずく", { descriptions: { ja: "架空の俳優", en: null } }),
  wd("Q900002", "灰谷ルカ", { descriptions: { ja: "架空の歌手", en: null } }),
  wd("Q900003", "森野しずく", {
    descriptions: { ja: "架空の同名の作家", en: null },
    occupations: [NOVELIST],
  }),
  wd("Q900004", "森野しずく", {
    descriptions: { ja: "架空の曲", en: null },
    instanceOf: ["Q7366"],
  }),
  wd("Q900010", "川辺みどり", { occupations: [NOVELIST], instanceOf: [HUMAN] }),
];
const SEARCH = {
  森野しずく: ["Q900001", "Q900003", "Q900004"],
  灰谷ルカ: ["Q900002"],
  川辺みどり: ["Q900010"],
};

function setup() {
  const inv = testDeps({
    wikidata: fakeWikidata(PEOPLE, SEARCH),
    pages: fakePages({ [URL_A]: { title: "架空のインタビュー", text: ARTICLE_A } }),
    llm: fakeLlm((req) => [
      {
        subject_name: req.user.includes("森野") ? "森野" : "灰谷",
        object_name: "川辺みどり",
        polarity: "likes",
        attribution: "self",
        quote: req.user.includes("森野")
          ? "川辺みどりさんの『夜の温室』は、いちばん好きな小説です"
          : "川辺みどりさんの本が、昔から好きです",
        work_title: req.user.includes("森野") ? "夜の温室" : null,
        translation: null,
      },
    ]),
  });
  const lines: string[] = [];
  const deps: InvestigateCommandDeps = {
    investigation: inv,
    readText: (path) => {
      if (path === "b.txt") return ARTICLE_B;
      throw new Error(`ENOENT: ${path}`);
    },
    out: (line) => lines.push(line),
    checkLlmReady: () => null,
  };
  const output = () => lines.splice(0).join("\n");
  return { inv, deps, output };
}

const run = (deps: InvestigateCommandDeps, args: string[]) => runInvestigateCommand(args, deps);

describe("pnpm cli investigate --dry-run", () => {
  it("Wikidata の人物を1人に決め、見積もりと今月の残額を表示する（LLMを呼ばず、DBにも書かない）", async () => {
    const { inv, deps, output } = setup();
    const code = await run(deps, [
      "灰谷ルカ",
      "--source",
      "url",
      URL_A,
      "--source",
      "paste",
      "b.txt",
      "--dry-run",
    ]);
    expect(code).toBe(0);
    expect(output()).toMatchSnapshot();
    expect(inv.llm.calls).toEqual([]);
    expect(inv.repo.state().entities).toEqual([]);
    expect(inv.repo.state().sourceDocs).toEqual([]);
    expect(inv.texts.files.size).toBe(0);
  });

  it("同名の候補が複数あれば、人物でない候補（曲など）を除いて、候補と QID を出して止まる", async () => {
    const { deps, output } = setup();
    expect(await run(deps, ["森野しずく", "--source", "url", URL_A, "--dry-run"])).toBe(1);
    expect(output()).toMatchSnapshot();
  });

  it("QID で選び直せる。キャッシュがある本文は0円と表示する", async () => {
    const { deps, output } = setup();
    expect(await run(deps, ["Q900001", "--source", "url", URL_A])).toBe(0);
    output();
    expect(await run(deps, ["Q900001", "--source", "url", URL_A, "--dry-run"])).toBe(0);
    expect(output()).toMatchSnapshot();
  });

  it("予算が足りなければ、実行しても budget_exceeded になると表示する", async () => {
    const { inv, deps, output } = setup();
    inv.budget = { monthlyLimitYen: 0.001, yenPerUsd: 150 };
    expect(await run(deps, ["Q900002", "--source", "paste", "b.txt", "--dry-run"])).toBe(0);
    expect(output()).toContain("予算が足りないため、実行しても budget_exceeded になります。");
  });
});

describe("pnpm cli investigate", () => {
  it("起点に追加して調査し、2人目で重なりが出る", async () => {
    const { inv, deps, output } = setup();
    expect(await run(deps, ["Q900001", "--source", "url", URL_A])).toBe(0);
    expect(
      await run(deps, ["灰谷ルカ", "--source", "paste", "b.txt", "--label", "架空の対談"]),
    ).toBe(0);
    expect(output()).toMatchSnapshot();
    expect(inv.llm.calls).toHaveLength(2);

    expect(runOverlapsCommand([], { repo: inv.repo, out: deps.out })).toBe(0);
    expect(output()).toMatchSnapshot();
  });

  it("API キーがなければ、LLM を呼ぶ前に止まる", async () => {
    const { inv, deps, output } = setup();
    deps.checkLlmReady = () => "ANTHROPIC_API_KEY がありません";
    expect(await run(deps, ["Q900002", "--source", "paste", "b.txt"])).toBe(1);
    expect(output()).toBe("ANTHROPIC_API_KEY がありません");
    expect(inv.repo.state().jobs).toEqual([]);
  });

  it.each([
    [[], "人物の名前か QID がありません"],
    [["森野"], "--source がありません"],
    [["森野", "--source", "pdf", "x"], "--source には url か paste を指定してください"],
    [["森野", "--label", "x"], "--label は --source のあとに書いてください"],
    [["森野", "--force"], "不明なオプション: --force"],
  ])("引数の誤り %j", (args, message) => {
    expect(parseInvestigateArgs(args)).toEqual({ ok: false, message });
  });
});

describe("pnpm cli seed", () => {
  it("1人に決まれば起点に追加し、2回目は「すでに起点」と表示する", async () => {
    const { inv, deps, output } = setup();
    const seedDeps = { resolution: inv, out: deps.out };
    expect(await runSeedCommand(["灰谷ルカ"], seedDeps)).toBe(0);
    expect(await runSeedCommand(["Q900002"], seedDeps)).toBe(0);
    expect(await runSeedCommand(["森野しずく"], seedDeps)).toBe(1);
    expect(await runSeedCommand(["存在しない人"], seedDeps)).toBe(1);
    expect(output()).toMatchSnapshot();
  });
});

describe("pnpm cli budget", () => {
  function budget(inv: TestDeps) {
    const lines: string[] = [];
    expect(runBudgetCommand([], { budget: inv, out: (l) => lines.push(l) })).toBe(0);
    return lines.join("\n");
  }

  it("当月の使用額と残額を円で表示する（先月の分は数えない）", () => {
    const { inv } = setup();
    inv.repo.insertCost({
      id: "cst_1",
      jobId: null,
      runId: null,
      kind: "llm",
      usd: 0.5,
      state: "settled",
      createdAt: "2026-10-31T14:59:59.000Z",
    });
    inv.repo.insertCost({
      id: "cst_2",
      jobId: null,
      runId: null,
      kind: "llm",
      usd: 0.0123,
      state: "settled",
      createdAt: "2026-10-31T15:00:00.000Z",
    });
    inv.repo.insertCost({
      id: "cst_3",
      jobId: null,
      runId: null,
      kind: "search",
      usd: 0.01,
      state: "settled",
      createdAt: "2026-11-20T00:00:00.000Z",
    });
    expect(budget(inv)).toMatchSnapshot();
  });

  it("--json では、pnpm metrics が読む形で出す", () => {
    const { inv } = setup();
    const lines: string[] = [];
    expect(runBudgetCommand(["--json"], { budget: inv, out: (l) => lines.push(l) })).toBe(0);
    expect(JSON.parse(lines.join(""))).toEqual({
      month: "2026-11",
      limitYen: 500,
      settledUsd: 0,
      settledYen: 0,
      remainingYen: 500,
      yenPerUsd: 150,
    });
  });
});
