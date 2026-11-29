// pnpm test がネットワークなしで通ることの確認（ステップ2の完了条件1・2。docs/spec/process.md）
import { describe, expect, it } from "vitest";
import { createReplayFetch, loadCassette } from "../../tools/cassette/cassette.ts";
import { WikidataHttpClient } from "./wikidata/client.ts";

describe("オフラインのテスト", () => {
  it("テストの中で本物の fetch を呼ぶと失敗する", async () => {
    await expect(fetch("https://www.wikidata.org/")).rejects.toThrow(
      "テストの中で fetch が呼ばれました",
    );
  });

  it("fetch を渡し忘れたアダプタも、実APIを呼ばずに失敗する", async () => {
    const client = new WikidataHttpClient({ fetchImpl: (url, init) => fetch(url, init) });
    await expect(client.searchEntities("吉本ばなな", { language: "ja" })).rejects.toThrow(
      "テストの中で fetch が呼ばれました",
    );
  });

  it("cassette がなければ「cassetteがありません」と明示して失敗する", () => {
    expect(() => loadCassette("wikidata/does-not-exist")).toThrow(
      /cassetteがありません: .*does-not-exist\.json。pnpm cassette:record wikidata\/does-not-exist で録画してください。/,
    );
  });

  it("cassette にないリクエストは、実APIを呼ばずに失敗する", async () => {
    const client = new WikidataHttpClient({
      fetchImpl: createReplayFetch(loadCassette("wikidata/search-en")),
    });
    await expect(client.searchEntities("別の検索語", { language: "en" })).rejects.toThrow(
      "cassetteに一致するリクエストがありません",
    );
  });
});
