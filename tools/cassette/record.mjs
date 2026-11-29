// pnpm cassette:record <name> [--local] [--url <url>] — 実APIを呼んで録画する（docs/spec/testing.md#録画再生cassette）
//   <name> だけ: tools/cassette/scenarios.ts の手順を録画する
//   --url <url>: そのページを URL取得アダプタで取って録画する
//   --local: test/fixtures/local/（gitignore）に保存する。許可リスト外のホストはこれが必要
// 録画のときの composition root。ポートの実装（adapters）を組み立てて手順に渡す（R5。テストからは import しない）
import { HttpPageFetcher } from "../../src/adapters/web/page-fetcher.ts";
import { WikidataHttpClient } from "../../src/adapters/wikidata/client.ts";
import { REPO_ROOT } from "../lib/repo.mjs";
import { recordCassette } from "./record.ts";
import { pageScenario, SCENARIOS } from "./scenarios.ts";

const args = process.argv.slice(2);
const local = args.includes("--local");
const urlIndex = args.indexOf("--url");
const url = urlIndex >= 0 ? args[urlIndex + 1] : undefined;
const name = args.find((a, i) => !a.startsWith("--") && (urlIndex < 0 || i !== urlIndex + 1));

if (!name || (urlIndex >= 0 && !url)) {
  console.error("使い方: pnpm cassette:record <name> [--local] [--url <url>]");
  console.error(`録画の手順がある名前: ${Object.keys(SCENARIOS).join(", ")}`);
  process.exit(1);
}
const run = url ? pageScenario(url) : SCENARIOS[name];
if (!run) {
  console.error(
    `録画の手順 "${name}" がありません。--url を付けるか、次から選んでください: ${Object.keys(SCENARIOS).join(", ")}`,
  );
  process.exit(1);
}

try {
  const { path, cassette } = await recordCassette({
    name,
    scenario: (fetchImpl) =>
      run({
        wikidata: new WikidataHttpClient({ fetchImpl }),
        pages: new HttpPageFetcher({ fetchImpl }),
      }),
    realFetch: fetch,
    local,
    root: REPO_ROOT,
    today: new Date().toISOString().slice(0, 10),
  });
  console.log(`録画しました: ${path}（${cassette.interactions.length}件）`);
  if (!local)
    console.log(
      "test/fixtures/PROVENANCE.json に出どころを登録しました。差分を確かめてからコミットしてください。",
    );
} catch (e) {
  console.error(`録画できませんでした: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
