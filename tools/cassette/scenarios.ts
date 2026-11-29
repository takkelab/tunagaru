// 録画の手順（cassette の名前 → 実APIへの呼び出し）。adapters のテストは、同じ手順を再生用の fetch で組み立てたポートで実行する。
// 手順はポートだけを受け取る（adapters を組み立てるのは record.mjs とテスト。R5）。手順を変えたら pnpm cassette:record <name> で録画し直す。
import type { PageFetcher } from "../../src/app/ports/page-fetcher.ts";
import type {
  WikidataClient,
  WikidataEntity,
  WikidataSearchHit,
  WikidataWork,
} from "../../src/app/ports/wikidata.ts";

export type ScenarioPorts = { wikidata: WikidataClient; pages: PageFetcher };
export type ScenarioRun = (ports: ScenarioPorts) => Promise<unknown>;

export type PersonWithWorks = {
  hits: WikidataSearchHit[];
  person: WikidataEntity | undefined;
  works: WikidataWork[];
  top: WikidataEntity[];
};

/** 人物を検索し、本人・作品一覧・上位の作品（作り手つき）を取る */
async function personWithWorks(
  wikidata: WikidataClient,
  name: string,
  works: number,
): Promise<PersonWithWorks> {
  const hits = await wikidata.searchEntities(name, { language: "ja", limit: 5 });
  const qid = hits[0]?.qid;
  if (!qid) throw new Error(`${name} が Wikidata で見つかりません`);
  const [person] = await wikidata.getEntities([qid]);
  const list = await wikidata.listWorksOf(qid, { limit: 20 });
  const top = await wikidata.getEntities(list.slice(0, works).map((w) => w.qid));
  return { hits, person, works: list, top };
}

export const SCENARIOS: Record<string, ScenarioRun> = {
  /** 作家（P50）と代表作（P800） */
  "wikidata/novelist": (p) => personWithWorks(p.wikidata, "吉本ばなな", 3),
  /** 映画監督（P57）と作曲者（P86） */
  "wikidata/director": (p) => personWithWorks(p.wikidata, "是枝裕和", 3),
  /** 音楽家（P175・P676・P86） */
  "wikidata/musician": (p) => personWithWorks(p.wikidata, "宇多田ヒカル", 3),
  /** 俳優（P161 の出演作） */
  "wikidata/actor": (p) => personWithWorks(p.wikidata, "南沙良", 2),
  /** 英語での検索 */
  "wikidata/search-en": (p) =>
    p.wikidata.searchEntities("Banana Yoshimoto", { language: "en", limit: 5 }),
};

/** --url で指定したページを、URL取得アダプタで取る（robots.txt も録画する） */
export function pageScenario(url: string): ScenarioRun {
  return async ({ pages }) => {
    const result = await pages.fetchPage(url);
    if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
    return result.page;
  };
}
