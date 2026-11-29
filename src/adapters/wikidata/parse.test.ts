// 応答の形の端のケース。入力は手で書いた最小の JSON（Wikidata の応答の形だけを真似た架空のデータ）
import { describe, expect, it } from "vitest";
import { parseClaimRows, parseEntities, parseSearch, parseWorks } from "./parse.ts";

const E = "http://www.wikidata.org/entity/";
const P = "http://www.wikidata.org/prop/direct/";
const uri = (value: string) => ({ type: "uri", value });
const lit = (value: string) => ({ type: "literal", value });

describe("parseSearch", () => {
  it("説明や一致した表記がない候補も null で返す", () => {
    expect(parseSearch({ search: [{ id: "Q1" }] })).toEqual([
      { qid: "Q1", label: null, description: null, matchedText: null },
    ]);
    expect(parseSearch({})).toEqual([]);
  });
});

describe("parseClaimRows", () => {
  it("値が QID でない行（文字列・プロパティ以外のURI）は捨てる", () => {
    const body = {
      results: {
        bindings: [
          { item: uri(`${E}Q1`), prop: uri(`${P}P31`), value: uri(`${E}Q5`) },
          { item: uri(`${E}Q1`), prop: uri(`${P}P31`), value: lit("文字列") },
          { item: uri(`${E}Q1`), prop: uri("http://example.org/x"), value: uri(`${E}Q5`) },
          { item: uri(`${E}L1`), prop: uri(`${P}P31`), value: uri(`${E}Q5`) },
        ],
      },
    };
    expect(parseClaimRows(body)).toEqual([{ item: "Q1", prop: "P31", value: "Q5" }]);
  });
});

describe("parseEntities", () => {
  it("見つからないエンティティは含めず、主張の重複はまとめる", () => {
    const body = {
      entities: {
        Q404: { id: "Q404", missing: "" },
        Q1: { id: "Q1", labels: { en: { value: "Someone" } } },
      },
    };
    const claims = [
      { item: "Q1", prop: "P106", value: "Q36180" },
      { item: "Q1", prop: "P106", value: "Q36180" },
      { item: "Q2", prop: "P106", value: "Q1" },
    ];
    expect(parseEntities(body, claims)).toEqual([
      {
        qid: "Q1",
        labels: { ja: null, en: "Someone" },
        descriptions: { ja: null, en: null },
        aliases: [],
        instanceOf: [],
        occupations: ["Q36180"],
        creators: [],
        notableWorks: [],
        wikipediaTitles: { ja: null, en: null },
      },
    ]);
  });
});

describe("parseWorks", () => {
  it("作品ごとにまとめ、サイトリンクの多い順、同じなら QID の番号順に並べる", () => {
    const row = (work: string, prop: string, links: string, ja?: string) => ({
      work: uri(`${E}${work}`),
      prop: uri(`${P}${prop}`),
      links: lit(links),
      ...(ja ? { jaLabel: lit(ja) } : {}),
    });
    const body = {
      results: {
        bindings: [
          row("Q20", "P161", "3", "出演作"),
          row("Q3", "P175", "3"),
          row("Q3", "P86", "3"),
          row("Q3", "P175", "3"),
          row("Q9", "P57", "7", "監督作"),
          row("Q8", "P999", "9"),
        ],
      },
    };
    expect(parseWorks(body)).toEqual([
      { qid: "Q9", labels: { ja: "監督作", en: null }, relations: ["director"], sitelinks: 7 },
      {
        qid: "Q3",
        labels: { ja: null, en: null },
        relations: ["composer", "performer"],
        sitelinks: 3,
      },
      { qid: "Q20", labels: { ja: "出演作", en: null }, relations: ["cast"], sitelinks: 3 },
    ]);
  });
});
