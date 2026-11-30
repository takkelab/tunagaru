// 根拠の表示ルール（docs/spec/screens.md#s3-重なりの一覧、#s5-根拠パネル右ドロワー）
import type { QuoteMatch } from "./quote/locate.ts";
import type { Attribution } from "./statement.ts";

/** 根拠パネルで、引用の前後に出す文脈の長さ（各側の文字数） */
export const CONTEXT_CHARS = 100;

/** 間違いが起きやすい根拠（あいまい一致、第三者の記述）。「要注意」の印を付ける */
export function needsCaution(evidence: { match: QuoteMatch; attribution: Attribution }): boolean {
  return evidence.match === "fuzzy" || evidence.attribution === "third_party";
}

/** 本文から、引用の位置の前後の文脈を切り出す。位置が本文の外なら空にする */
export function contextAround(
  body: string,
  spanStart: number,
  spanEnd: number,
  chars = CONTEXT_CHARS,
): { before: string; after: string } {
  if (spanStart < 0 || spanEnd < spanStart || spanEnd > body.length) {
    return { before: "", after: "" };
  }
  return {
    before: body.slice(Math.max(0, spanStart - chars), spanStart),
    after: body.slice(spanEnd, spanEnd + chars),
  };
}

export type ExternalLink = { label: string; url: string };

/**
 * 主体の外部リンク（S4: Wikipedia ja／en と Wikidata）。記事名を持たないので、
 * Wikidata の Special:GoToLinkedPage で、その言語版の記事へ飛ばす
 */
export function entityLinks(qid: string | null): ExternalLink[] {
  if (qid === null) return [];
  return [
    { label: "Wikipedia（日本語）", url: goToLinkedPage("jawiki", qid) },
    { label: "Wikipedia（英語）", url: goToLinkedPage("enwiki", qid) },
    { label: "Wikidata", url: wikidataUrl(qid) },
  ];
}

/** 作品の外部リンク。店・配信サービスの検索URLはステップ7で足す */
export function workLinks(qid: string | null): ExternalLink[] {
  return qid === null ? [] : [{ label: "Wikidata", url: wikidataUrl(qid) }];
}

const wikidataUrl = (qid: string) => `https://www.wikidata.org/wiki/${qid}`;
const goToLinkedPage = (site: string, qid: string) =>
  `https://www.wikidata.org/wiki/Special:GoToLinkedPage/${site}/${qid}`;
