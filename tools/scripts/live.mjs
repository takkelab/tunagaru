// pnpm test:live の入口。実行前に見積もり額を出す（docs/spec/testing.md#live-と評価）。
// いまは無料のAPI（Wikidata・Wikipedia）だけを呼ぶので、見積もりは0円で、確認を求めずに実行する。
// 有料の呼び出し（Anthropic）を足すステップ3で、確認（--yes で省略）と予算の確認を入れる。
import { join } from "node:path";
import { REPO_ROOT, runNodeBin } from "../lib/repo.mjs";

const args = process.argv.slice(2).filter((a) => a !== "--yes");
console.log(
  "pnpm test:live: 実APIを呼びます（Wikidata の検索、Wikipedia のページの取得）。見積もり: 0円（無料のAPIのみ）",
);
const vitest = join(REPO_ROOT, "node_modules", "vitest", "vitest.mjs");
const result = runNodeBin(vitest, ["run", "--config", "vitest.live.config.ts", ...args], {
  cwd: REPO_ROOT,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
