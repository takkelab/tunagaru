// 記事のURLから本文を取るポート（docs/spec/architecture.md の adapters/web）

export type FetchedPage = {
  /** リダイレクト後のURL */
  url: string;
  title: string | null;
  /** <html lang> の値 */
  lang: string | null;
  paragraphs: string[];
  /** 段落を空行でつないだ本文 */
  text: string;
};

export type PageFetchFailure = {
  reason: "robots_disallowed" | "http_error" | "unsupported_content" | "empty" | "network";
  message: string;
  status: number | null;
};

export type PageFetchResult = { ok: true; page: FetchedPage } | ({ ok: false } & PageFetchFailure);

export interface PageFetcher {
  fetchPage(url: string): Promise<PageFetchResult>;
}
