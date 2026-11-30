// pnpm cli search の出力（人物はすべて架空）
import { describe, expect, it } from "vitest";
import { fakeWikidata, NOVELIST, testDeps, wd } from "../../app/__tests__/fakes.ts";
import { addSeed, ensureEntityFromWikidata } from "../../app/usecases/entities.ts";
import { runSearchCommand } from "./search.ts";

function setup(options: { down?: boolean } = {}) {
  const inner = fakeWikidata(
    [wd("Q900010", "川辺みどり", { occupations: [NOVELIST] }), wd("Q900011", "川辺みどり")],
    { 川辺みどり: ["Q900010", "Q900011"] },
  );
  const wikidata = options.down
    ? { ...inner, searchEntities: () => Promise.reject(new Error("接続できません（テスト）")) }
    : inner;
  const deps = testDeps({ wikidata });
  const lines: string[] = [];
  return { deps, lines, out: (line: string) => void lines.push(line) };
}

describe("pnpm cli search", () => {
  it("ローカルの主体を先に、ローカルにない Wikidata の候補を後に出す", async () => {
    const { deps, lines, out } = setup();
    addSeed(deps, ensureEntityFromWikidata(deps, wd("Q900010", "川辺みどり")).id);
    expect(await runSearchCommand(["川辺みどり"], { resolution: deps, out })).toBe(0);
    expect(lines).toEqual([
      "ローカル: 1件",
      "  Q900010  川辺みどり（起点）",
      "Wikidata: 1件",
      "  Q900011  川辺みどり",
    ]);
  });

  it("検索語がなければ使い方を出す", async () => {
    const { deps, lines, out } = setup();
    expect(await runSearchCommand([], { resolution: deps, out })).toBe(2);
    expect(lines).toEqual(["使い方: pnpm cli search <名前 か QID>"]);
  });

  it("Wikidata に接続できなければ、理由を出して 1 で終わる", async () => {
    const { deps, lines, out } = setup({ down: true });
    expect(await runSearchCommand(["川辺みどり"], { resolution: deps, out })).toBe(1);
    expect(lines).toEqual([
      "検索できませんでした（Wikidataに接続できません（接続できません（テスト）））",
    ]);
  });
});
