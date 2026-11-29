// WikidataClient ポートの実装（wbsearchentities・wbgetentities・SPARQL）
import type { FetchLike } from "../../app/ports/fetch.ts";
import type {
  WikidataClient,
  WikidataEntity,
  WikidataLang,
  WikidataSearchHit,
  WikidataWork,
} from "../../app/ports/wikidata.ts";
import {
  compareQid,
  ENTITY_PROPS,
  parseClaimRows,
  parseEntities,
  parseSearch,
  parseWorks,
  WORK_PROPS,
} from "./parse.ts";

const API = "https://www.wikidata.org/w/api.php";
const SPARQL = "https://query.wikidata.org/sparql";
export const USER_AGENT = "tunagaru/0.1 (personal, non-commercial)";
/** wbgetentities に一度に渡せる ID の上限 */
const BATCH = 50;

export class WikidataHttpClient implements WikidataClient {
  readonly #fetch: FetchLike;

  constructor(options: { fetchImpl: FetchLike }) {
    this.#fetch = options.fetchImpl;
  }

  async searchEntities(
    query: string,
    options: { language: WikidataLang; limit?: number },
  ): Promise<WikidataSearchHit[]> {
    const params = new URLSearchParams({
      action: "wbsearchentities",
      format: "json",
      type: "item",
      language: options.language,
      uselang: options.language,
      limit: String(options.limit ?? 10),
      search: query,
    });
    return parseSearch(await this.#get(`${API}?${params}`));
  }

  async getEntities(qids: string[]): Promise<WikidataEntity[]> {
    const ids = [...new Set(qids)].filter((q) => /^Q\d+$/.test(q)).sort(compareQid);
    const out: WikidataEntity[] = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      const batch = ids.slice(i, i + BATCH);
      const params = new URLSearchParams({
        action: "wbgetentities",
        format: "json",
        ids: batch.join("|"),
        props: "labels|descriptions|aliases|sitelinks",
        languages: "ja|en",
        sitefilter: "jawiki|enwiki",
      });
      const body = await this.#get(`${API}?${params}`);
      // QID だけを主張の値に持つ真の値（wdt:）を、SPARQL でまとめて取る
      const query = [
        "SELECT ?item ?prop ?value WHERE {",
        `  VALUES ?item { ${batch.map((q) => `wd:${q}`).join(" ")} }`,
        `  VALUES ?prop { ${ENTITY_PROPS.map((p) => `wdt:${p}`).join(" ")} }`,
        "  ?item ?prop ?value .",
        "}",
      ].join("\n");
      const claims = parseClaimRows(await this.#sparql(query));
      out.push(...parseEntities(body, claims));
    }
    return out;
  }

  async listWorksOf(qid: string, options: { limit?: number } = {}): Promise<WikidataWork[]> {
    if (!/^Q\d+$/.test(qid)) throw new Error(`QID の形ではありません: ${qid}`);
    const limit = options.limit ?? 100;
    const query = [
      "SELECT ?work ?prop ?links ?jaLabel ?enLabel WHERE {",
      `  VALUES ?prop { ${Object.keys(WORK_PROPS)
        .map((p) => `wdt:${p}`)
        .join(" ")} }`,
      `  ?work ?prop wd:${qid} .`,
      "  ?work wikibase:sitelinks ?links .",
      '  OPTIONAL { ?work rdfs:label ?jaLabel . FILTER(LANG(?jaLabel) = "ja") }',
      '  OPTIONAL { ?work rdfs:label ?enLabel . FILTER(LANG(?enLabel) = "en") }',
      "}",
      "ORDER BY DESC(?links) ?work",
      // 1つの作品が複数の行（役割ごと）になるので、行は多めに取ってから作品の数で切る
      `LIMIT ${limit * Object.keys(WORK_PROPS).length}`,
    ].join("\n");
    return parseWorks(await this.#sparql(query)).slice(0, limit);
  }

  #sparql(query: string): Promise<unknown> {
    const params = new URLSearchParams({ format: "json", query });
    return this.#get(`${SPARQL}?${params}`, "application/sparql-results+json");
  }

  async #get(url: string, accept = "application/json"): Promise<unknown> {
    const res = await this.#fetch(url, { headers: { "user-agent": USER_AGENT, accept } });
    if (!res.ok) {
      throw new Error(`Wikidata の取得に失敗しました（HTTP ${res.status}）: ${url}`);
    }
    return res.json();
  }
}
