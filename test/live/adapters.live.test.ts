// 実APIを呼ぶスモークテスト（pnpm test:live）。手元でのみ実行し、CIでは実行しない（ADR 0015）
// Anthropic の呼び出しは extract.live.test.ts にある。
import { describe, expect, it } from "vitest";
import { HttpPageFetcher } from "../../src/adapters/web/page-fetcher.ts";
import { WikidataHttpClient } from "../../src/adapters/wikidata/client.ts";

const fetchImpl = (url: string, init?: RequestInit) => fetch(url, init);

describe("live: Wikidata", () => {
  it("吉本ばななを検索すると、本人（Q238970）が候補に入る", async () => {
    const hits = await new WikidataHttpClient({ fetchImpl }).searchEntities("吉本ばなな", {
      language: "ja",
      limit: 5,
    });
    expect(hits.map((h) => h.qid)).toContain("Q238970");
  });
});

describe("live: URL取得", () => {
  it("Wikipedia のページを取り、タイトルと本文の段落を取る", async () => {
    const result = await new HttpPageFetcher({ fetchImpl }).fetchPage(
      "https://ja.wikipedia.org/wiki/%E5%90%89%E6%9C%AC%E3%81%B0%E3%81%AA%E3%81%AA",
    );
    if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
    expect(result.page.title).toContain("吉本ばなな");
    expect(result.page.lang).toBe("ja");
    expect(result.page.paragraphs.length).toBeGreaterThan(5);
    expect(result.page.text).toContain("キッチン");
  });
});
