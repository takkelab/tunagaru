// pnpm cassette:record のテスト（ステップ2の完了条件5）。実APIの代わりに偽の fetch を渡す
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeTree, randomAlnum, runScript } from "../lib/test-helpers.ts";
import { type FetchLike, loadCassette } from "./cassette.ts";
import { provenanceOf, recordCassette, type Scenario } from "./record.ts";

const TODAY = "2026-11-29";
const PROVENANCE = JSON.stringify({ version: 1, files: {} });

/** 呼ばれたURLを覚え、決まった応答を返す「実API」の代わり */
function fakeReal(body = '{"ok":true}', headers: Record<string, string> = {}) {
  const calls: string[] = [];
  const realFetch: FetchLike = async (input) => {
    calls.push(String(input));
    return new Response(body, { headers: { "content-type": "application/json", ...headers } });
  };
  return { calls, realFetch };
}

const get =
  (url: string, init?: RequestInit): Scenario =>
  async (f) => {
    await (await f(url, init)).text();
  };

describe("recordCassette", () => {
  it("許可リスト外のホストは、実APIを呼ばずに拒否し、何も保存しない", async () => {
    const root = makeTree({ "test/fixtures/PROVENANCE.json": PROVENANCE });
    const { calls, realFetch } = fakeReal();
    await expect(
      recordCassette({
        name: "web/news",
        scenario: get("https://news.example.co.jp/interview"),
        realFetch,
        root,
        today: TODAY,
      }),
    ).rejects.toThrow("ホスト news.example.co.jp は録画の許可リストにありません");
    expect(calls).toEqual([]);
    expect(existsSync(join(root, "test/fixtures/cassettes/web/news.json"))).toBe(false);
    expect(readFileSync(join(root, "test/fixtures/PROVENANCE.json"), "utf8")).toBe(PROVENANCE);
  });

  it("--local なら許可リスト外のホストも録画し、test/fixtures/local/ に保存する（PROVENANCE には登録しない）", async () => {
    const root = makeTree({ "test/fixtures/PROVENANCE.json": PROVENANCE });
    const { calls, realFetch } = fakeReal("<html></html>", { "set-cookie": "s=1" });
    const { path } = await recordCassette({
      name: "web/news",
      scenario: get("https://news.example.co.jp/interview"),
      realFetch,
      local: true,
      root,
      today: TODAY,
    });
    expect(calls).toEqual(["https://news.example.co.jp/interview"]);
    expect(path).toBe(join(root, "test", "fixtures", "local", "web", "news.json"));
    const saved = JSON.parse(readFileSync(path, "utf8"));
    expect(saved.interactions[0].response).toEqual({
      status: 200,
      headers: { "content-type": "application/json" },
      body: "<html></html>",
    });
    expect(existsSync(join(root, "test/fixtures/cassettes/web/news.json"))).toBe(false);
    expect(readFileSync(join(root, "test/fixtures/PROVENANCE.json"), "utf8")).toBe(PROVENANCE);
  });

  it("許可リストのホストは cassettes/ に保存し、秘密情報を除いて、出どころを登録する", async () => {
    const root = makeTree({ "test/fixtures/PROVENANCE.json": PROVENANCE });
    const { realFetch } = fakeReal();
    const key = randomAlnum(24);
    const url = "https://www.wikidata.org/w/api.php?action=wbsearchentities&search=x";
    await recordCassette({
      name: "wikidata/x",
      scenario: get(`${url}&api_key=${key}`, {
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
      }),
      realFetch,
      root,
      today: TODAY,
    });
    const text = readFileSync(join(root, "test/fixtures/cassettes/wikidata/x.json"), "utf8");
    expect(text).not.toContain(key);
    expect(loadCassette("wikidata/x", { root }).interactions[0]?.request).toEqual({
      method: "GET",
      url,
      headers: { accept: "application/json" },
      body: null,
    });
    expect(JSON.parse(readFileSync(join(root, "test/fixtures/PROVENANCE.json"), "utf8"))).toEqual({
      version: 1,
      files: {
        "cassettes/wikidata/x.json": {
          source: "wikidata",
          url,
          retrieved: TODAY,
          license: "CC0 1.0",
        },
      },
    });
  });

  it("Anthropic の録画は、予算の確認を入れるまで拒否する", async () => {
    const root = makeTree({});
    const { calls, realFetch } = fakeReal();
    await expect(
      recordCassette({
        name: "anthropic/x",
        scenario: get("https://api.anthropic.com/v1/messages", { method: "POST", body: "{}" }),
        realFetch,
        root,
        today: TODAY,
      }),
    ).rejects.toThrow("Anthropic の録画は、予算の確認");
    expect(calls).toEqual([]);
  });

  it("リクエストが1つもなければ失敗する", async () => {
    await expect(
      recordCassette({
        name: "x",
        scenario: async () => {},
        realFetch: fakeReal().realFetch,
        root: makeTree({}),
        today: TODAY,
      }),
    ).rejects.toThrow("リクエストが1つもありませんでした");
  });
});

describe("provenanceOf", () => {
  const it1 = (url: string, body = "") => ({
    request: { method: "GET", url, headers: {}, body: null },
    response: { status: 200, headers: {}, body },
  });

  it("Wikipedia のページは、応答の wgRevisionId を版として登録する（robots.txt は判定に使わない）", () => {
    const cassette = {
      version: 1 as const,
      interactions: [
        it1("https://ja.wikipedia.org/robots.txt"),
        it1(
          "https://ja.wikipedia.org/wiki/X",
          '<script>RLCONF={"wgRevisionId":123456,"x":1}</script>',
        ),
      ],
    };
    expect(provenanceOf(cassette, TODAY)).toEqual({
      source: "wikipedia",
      url: "https://ja.wikipedia.org/wiki/X",
      revision: "123456",
      retrieved: TODAY,
      license: "CC BY-SA 4.0",
    });
  });

  it.each([
    ["版がない Wikipedia", [it1("https://ja.wikipedia.org/wiki/X")], "wgRevisionId"],
    [
      "出どころが2つ",
      [it1("https://ja.wikipedia.org/wiki/X"), it1("https://www.wikidata.org/w/api.php")],
      "1つに決められません",
    ],
    [
      "自動で登録できないホスト",
      [it1("https://musicbrainz.org/ws/2/artist")],
      "手で登録してください",
    ],
  ])("%s は失敗する", (_, interactions, message) => {
    expect(() => provenanceOf({ version: 1, interactions }, TODAY)).toThrow(message);
  });
});

describe("record.mjs（コマンド）", () => {
  it("名前がなければ使い方を出して失敗する", () => {
    const r = runScript("tools/cassette/record.mjs");
    expect(r.status).toBe(1);
    expect(r.output).toContain("使い方: pnpm cassette:record <name>");
  });

  it("手順のない名前は失敗する", () => {
    const r = runScript("tools/cassette/record.mjs", ["wikidata/unknown"]);
    expect(r.status).toBe(1);
    expect(r.output).toContain('録画の手順 "wikidata/unknown" がありません');
  });

  it("--url に許可リスト外のホストを指定すると、通信する前に拒否する", () => {
    const r = runScript("tools/cassette/record.mjs", [
      "web/x",
      "--url",
      "https://news.example.co.jp/a",
    ]);
    expect(r.status).toBe(1);
    expect(r.output).toContain("ホスト news.example.co.jp は録画の許可リストにありません");
    expect(r.output).toContain("--local");
  });
});
