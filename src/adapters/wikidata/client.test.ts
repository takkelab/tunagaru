// Wikidata アダプタの録画再生テスト。cassette は tools/cassette/scenarios.ts の手順で録画した（CC0）
import { describe, expect, it } from "vitest";
import { createReplayFetch, loadCassette } from "../../../tools/cassette/cassette.ts";
import { type PersonWithWorks, SCENARIOS } from "../../../tools/cassette/scenarios.ts";
import type { PageFetcher } from "../../app/ports/page-fetcher.ts";
import { WikidataHttpClient } from "./client.ts";

const noPages: PageFetcher = { fetchPage: () => Promise.reject(new Error("呼ばれないはず")) };

/** 録画と同じ手順を、cassette を再生する fetch で組み立てた WikidataClient で実行する */
async function run(name: string): Promise<unknown> {
  const scenario = SCENARIOS[name];
  if (!scenario) throw new Error(`録画の手順がありません: ${name}`);
  const wikidata = new WikidataHttpClient({ fetchImpl: createReplayFetch(loadCassette(name)) });
  return scenario({ wikidata, pages: noPages });
}

const replay = async (name: string) => (await run(name)) as PersonWithWorks;

describe("WikidataHttpClient（録画の再生）", () => {
  it("作家を検索し、別名・職業・代表作（P800）と、作品の著者（P50）を取る", async () => {
    const r = await replay("wikidata/novelist");
    expect(r.hits).toEqual([
      {
        qid: "Q238970",
        label: "吉本ばなな",
        description: "日本の小説家",
        matchedText: "吉本ばなな",
      },
    ]);
    expect(r.person).toEqual({
      qid: "Q238970",
      labels: { ja: "吉本ばなな", en: "Banana Yoshimoto" },
      descriptions: { ja: "日本の小説家", en: "Japanese writer" },
      aliases: [
        { lang: "ja", name: "よしもとばなな" },
        { lang: "en", name: "Yoshimoto Banana" },
      ],
      instanceOf: ["Q5"],
      occupations: ["Q36180", "Q6625963", "Q11774202", "Q15949613"],
      creators: [],
      notableWorks: ["Q849015", "Q2246971", "Q115799118"],
      wikipediaTitles: { ja: "吉本ばなな", en: "Banana Yoshimoto" },
    });
    expect(r.works).toHaveLength(20);
    expect(r.works[0]).toEqual({
      qid: "Q2246971",
      labels: { ja: "キッチン", en: "Kitchen" },
      relations: ["author"],
      sitelinks: 16,
    });
    // getEntities は QID の番号順に返す
    expect(r.top.map((e) => e.qid)).toEqual(["Q849015", "Q2246971", "Q3999988"]);
    expect(r.top[1]).toEqual({
      qid: "Q2246971",
      labels: { ja: "キッチン", en: "Kitchen" },
      descriptions: { ja: "吉本ばななの小説", en: "1988 novel by Banana Yoshimoto" },
      aliases: [],
      instanceOf: ["Q7725634"],
      occupations: [],
      creators: [{ role: "author", qid: "Q238970" }],
      notableWorks: [],
      wikipediaTitles: { ja: "キッチン (小説)", en: "Kitchen (novel)" },
    });
  });

  it("映画の監督（P57）と作曲者（P86）を取る", async () => {
    const r = await replay("wikidata/director");
    expect(r.works.slice(0, 2)).toEqual([
      {
        qid: "Q48765577",
        labels: { ja: "万引き家族", en: "Shoplifters" },
        relations: ["director"],
        sitelinks: 39,
      },
      {
        qid: "Q116687945",
        labels: { ja: "怪物", en: "Monster" },
        relations: ["director"],
        sitelinks: 26,
      },
    ]);
    expect(r.top.map((e) => ({ qid: e.qid, creators: e.creators }))).toEqual([
      {
        qid: "Q612298",
        creators: [
          { role: "composer", qid: "Q2749030" },
          { role: "director", qid: "Q740758" },
        ],
      },
      {
        qid: "Q48765577",
        creators: [
          { role: "composer", qid: "Q705221" },
          { role: "director", qid: "Q740758" },
        ],
      },
      {
        qid: "Q116687945",
        creators: [
          { role: "composer", qid: "Q345494" },
          { role: "director", qid: "Q740758" },
        ],
      },
    ]);
  });

  it("音楽家の作品では、作詞・作曲・演奏の役割を1つの作品にまとめる", async () => {
    const r = await replay("wikidata/musician");
    expect(r.works[2]).toEqual({
      qid: "Q1406941",
      labels: { ja: "First Love", en: "First Love" },
      relations: ["lyricist", "composer", "performer"],
      sitelinks: 9,
    });
    expect(r.top[2]?.creators).toEqual([
      { role: "lyricist", qid: "Q234598" },
      { role: "composer", qid: "Q234598" },
      { role: "performer", qid: "Q234598" },
    ]);
  });

  it("俳優の作品一覧に、出演作（P161）を cast として含める", async () => {
    const r = await replay("wikidata/actor");
    expect(r.person?.labels).toEqual({ ja: "南沙良", en: "Sara Minami" });
    expect(r.works[0]).toEqual({
      qid: "Q81412942",
      labels: { ja: "鎌倉殿の13人", en: "The 13 Lords of the Shogun" },
      relations: ["cast"],
      sitelinks: 8,
    });
    expect(r.works.every((w) => w.relations.includes("cast"))).toBe(true);
  });

  it("英語で検索する", async () => {
    expect(await run("wikidata/search-en")).toEqual([
      {
        qid: "Q238970",
        label: "Banana Yoshimoto",
        description: "Japanese writer",
        matchedText: "Banana Yoshimoto",
      },
    ]);
  });
});

describe("WikidataHttpClient（入力と失敗）", () => {
  it("HTTP の失敗は、状態コードとURLつきで失敗させる", async () => {
    const client = new WikidataHttpClient({
      fetchImpl: async () => new Response("busy", { status: 429 }),
    });
    await expect(client.searchEntities("x", { language: "ja" })).rejects.toThrow("HTTP 429");
  });

  it("QID の形でない値は SPARQL に埋め込まない", async () => {
    const client = new WikidataHttpClient({
      fetchImpl: () => Promise.reject(new Error("呼ばれないはず")),
    });
    await expect(client.listWorksOf("Q1 } ; DROP")).rejects.toThrow("QID の形ではありません");
    expect(await client.getEntities(["not-a-qid"])).toEqual([]);
  });

  it("51件以上の QID は50件ずつに分けて取る（重複は1回だけ）", async () => {
    const urls: string[] = [];
    const client = new WikidataHttpClient({
      fetchImpl: async (url) => {
        urls.push(url);
        return Response.json(
          url.includes("sparql") ? { results: { bindings: [] } } : { entities: {} },
        );
      },
    });
    const qids = Array.from({ length: 51 }, (_, i) => `Q${i + 1}`);
    await client.getEntities([...qids, "Q1"]);
    const idsParams = urls
      .filter((u) => u.includes("wbgetentities"))
      .map((u) => new URL(u).searchParams.get("ids"));
    expect(idsParams.map((ids) => ids?.split("|").length)).toEqual([50, 1]);
    expect(idsParams[1]).toBe("Q51");
  });
});
