// Wikidata のポート（docs/spec/data.md#名寄せ）
import type { CreatorRole, WorkRelation } from "../../domain/creator-role.ts";

export type WikidataLang = "ja" | "en";
export type Labels = { ja: string | null; en: string | null };

export type WikidataSearchHit = {
  qid: string;
  label: string | null;
  description: string | null;
  /** 検索語に一致した表記（別名で一致した場合はその別名） */
  matchedText: string | null;
};

export type WikidataEntity = {
  qid: string;
  labels: Labels;
  descriptions: Labels;
  aliases: { lang: WikidataLang; name: string }[];
  /** P31（何であるか） */
  instanceOf: string[];
  /** P106（職業） */
  occupations: string[];
  /** 作品の作り手（P50・P676・P86・P175・P57） */
  creators: { role: CreatorRole; qid: string }[];
  /** P800（代表作） */
  notableWorks: string[];
  /** 日本語版・英語版 Wikipedia の記事名 */
  wikipediaTitles: Labels;
};

export type WikidataWork = {
  qid: string;
  labels: Labels;
  /** その人物との関係（作り手としての役割か、P161 の出演） */
  relations: WorkRelation[];
  /** サイトリンクの数（知られている度合いの目安。並び順に使う） */
  sitelinks: number;
};

export interface WikidataClient {
  searchEntities(
    query: string,
    options: { language: WikidataLang; limit?: number },
  ): Promise<WikidataSearchHit[]>;
  /** 見つからない QID は結果に含めない */
  getEntities(qids: string[]): Promise<WikidataEntity[]>;
  /** 人物の作品一覧。サイトリンクの多い順 */
  listWorksOf(qid: string, options?: { limit?: number }): Promise<WikidataWork[]>;
}
