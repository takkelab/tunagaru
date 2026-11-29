// CLI の composition root（docs/spec/architecture.md#層と依存の向き）。adapters を組み立てて、コマンドに渡す
import { readFileSync } from "node:fs";
import { DEFAULT_DB_PATH, openMigratedDb } from "../adapters/db/repo.ts";
import { networkFetch } from "../adapters/index.ts";
import { HttpPageFetcher } from "../adapters/web/page-fetcher.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, YEN_PER_USD } from "../shared/config/extraction.ts";
import { DEFAULT_MODEL, MODEL_PRICES } from "../shared/config/models.ts";
import { extractionOutputJsonSchema } from "../shared/contract/index.ts";
import { runDbMigrateCommand } from "./commands/db-migrate.ts";
import { runExtractCommand } from "./commands/extract.ts";

const COMMANDS = ["extract", "db:migrate"] as const;
const [command, ...args] = process.argv.slice(2);

async function main(): Promise<number> {
  switch (command) {
    case "extract": {
      const price = MODEL_PRICES[DEFAULT_MODEL];
      if (!price) throw new Error(`モデル ${DEFAULT_MODEL} の単価が設定にありません`);
      const pages = new HttpPageFetcher({ fetchImpl: networkFetch });
      return runExtractCommand(args, {
        readText: (path) => readFileSync(path, "utf8"),
        fetchPage: (url) => pages.fetchPage(url),
        out: (line) => console.log(line),
        settings: { model: DEFAULT_MODEL, maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS, price },
        jsonSchema: extractionOutputJsonSchema(),
        yenPerUsd: YEN_PER_USD,
      });
    }
    case "db:migrate":
      return runDbMigrateCommand(args, {
        defaultPath: DEFAULT_DB_PATH,
        migrate: (path) => openMigratedDb(path).$client.close(),
        out: (line) => console.log(line),
      });
    default:
      console.log(`使い方: pnpm cli <${COMMANDS.join("|")}> ...`);
      console.log(
        "ほかのコマンド（search・seed・investigate・overlaps・budget）はステップ5以降で足します。",
      );
      return command === undefined ? 0 : 2;
  }
}

process.exitCode = await main();
