// pnpm test:live の入口。実行前に見積もり額を出し、確認を求める（--yes で省略できる）。docs/spec/testing.md#live-と評価
// 有料の呼び出しは Haiku での抽出1回（test/live/extract.live.test.ts）。予算の確認と cost_ledger への記録はステップ5で足す。
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { REPO_ROOT, runNodeBin } from "../lib/repo.mjs";
import { estimateLiveYen } from "./live-estimate.ts";

const argv = process.argv.slice(2);
const yes = argv.includes("--yes");
const args = argv.filter((a) => a !== "--yes");

const envFile = join(REPO_ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const yen = estimateLiveYen(REPO_ROOT);
console.log(
  [
    "pnpm test:live: 実APIを呼びます。",
    "  - Wikidata の検索、Wikipedia のページの取得（無料）",
    `  - Anthropic（Haiku）で架空の記事から1回抽出する: 見積もり 最大 ${yen.toFixed(2)}円`,
  ].join("\n"),
);

if (!yes) {
  if (!process.stdin.isTTY) {
    console.error("確認できないため中止しました。続けるには --yes を付けてください。");
    process.exit(1);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("実行しますか？ [y/N] ");
  rl.close();
  if (answer.trim().toLowerCase() !== "y") {
    console.log("中止しました。");
    process.exit(1);
  }
}

const vitest = join(REPO_ROOT, "node_modules", "vitest", "vitest.mjs");
const result = runNodeBin(vitest, ["run", "--config", "vitest.live.config.ts", ...args], {
  cwd: REPO_ROOT,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
