// CLI の composition root（docs/spec/architecture.md#層と依存の向き）。adapters を組み立てて、コマンドに渡す
import { readFileSync } from "node:fs";
import { AnthropicLlmClient } from "../adapters/anthropic/client.ts";
import { systemClock } from "../adapters/clock/clock.ts";
import { DEFAULT_DB_PATH, FileTextStore, openMigratedDb, sqliteRepo } from "../adapters/db/repo.ts";
import { ulidGenerator } from "../adapters/id/ulid.ts";
import { networkFetch } from "../adapters/index.ts";
import { HttpPageFetcher } from "../adapters/web/page-fetcher.ts";
import { WikidataHttpClient } from "../adapters/wikidata/client.ts";
import type { InvestigationDeps } from "../app/usecases/investigate.ts";
import { settingsBacked } from "../app/usecases/settings.ts";
import { anthropicApiKey, loadDotEnv } from "../shared/config/budget.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, YEN_PER_USD } from "../shared/config/extraction.ts";
import { DEFAULT_MODEL, MODEL_PRICES } from "../shared/config/models.ts";
import { defaultSettings } from "../shared/config/settings.ts";
import { extractionOutputJsonSchema, parseExtractionOutput } from "../shared/contract/index.ts";
import { runBudgetCommand } from "./commands/budget.ts";
import { runDbMigrateCommand } from "./commands/db-migrate.ts";
import { runExtractCommand } from "./commands/extract.ts";
import { runInvestigateCommand } from "./commands/investigate.ts";
import { runOverlapsCommand } from "./commands/overlaps.ts";
import { runSearchCommand } from "./commands/search.ts";
import { runSeedCommand } from "./commands/seed.ts";

const COMMANDS = [
  "search",
  "seed",
  "investigate",
  "overlaps",
  "budget",
  "extract",
  "db:migrate",
] as const;
const [command, ...args] = process.argv.slice(2);
const out = (line: string) => console.log(line);

function modelPrice() {
  const price = MODEL_PRICES[DEFAULT_MODEL];
  if (!price) throw new Error(`モデル ${DEFAULT_MODEL} の単価が設定にありません`);
  return price;
}

/**
 * DB と外部の部品を組み立てる。API キーは LLM を呼ぶときにだけ求める。
 * モデルと予算は、画面（S8）で保存した設定を使う（なければ .env と既定値）
 */
function investigationDeps(): InvestigationDeps {
  loadDotEnv();
  const clock = systemClock;
  const apiKey = anthropicApiKey();
  const base = {
    repo: sqliteRepo(openMigratedDb(DEFAULT_DB_PATH)),
    ids: ulidGenerator(clock),
    clock,
    wikidata: new WikidataHttpClient({ fetchImpl: networkFetch }),
    pages: new HttpPageFetcher({ fetchImpl: networkFetch }),
    texts: new FileTextStore("."),
    llm: new AnthropicLlmClient({
      apiKey: apiKey ?? "",
      fetchImpl: networkFetch,
      prices: MODEL_PRICES,
    }),
    output: { jsonSchema: extractionOutputJsonSchema(), parse: parseExtractionOutput },
  };
  return settingsBacked(base, defaultSettings(), MODEL_PRICES, EXTRACTION_MAX_OUTPUT_TOKENS);
}

async function main(): Promise<number> {
  switch (command) {
    case "search":
      return runSearchCommand(args, { resolution: investigationDeps(), out });
    case "seed":
      return runSeedCommand(args, { resolution: investigationDeps(), out });
    case "investigate":
      return runInvestigateCommand(args, {
        investigation: investigationDeps(),
        readText: (path) => readFileSync(path, "utf8"),
        out,
        checkLlmReady: () =>
          anthropicApiKey()
            ? null
            : "ANTHROPIC_API_KEY がありません。.env に書いてください（.env.example を参照）",
      });
    case "overlaps":
      return runOverlapsCommand(args, { repo: investigationDeps().repo, out });
    case "budget":
      return runBudgetCommand(args, { budget: investigationDeps(), out });
    case "extract": {
      const pages = new HttpPageFetcher({ fetchImpl: networkFetch });
      return runExtractCommand(args, {
        readText: (path) => readFileSync(path, "utf8"),
        fetchPage: (url) => pages.fetchPage(url),
        out,
        settings: {
          model: DEFAULT_MODEL,
          maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS,
          price: modelPrice(),
        },
        jsonSchema: extractionOutputJsonSchema(),
        yenPerUsd: YEN_PER_USD,
      });
    }
    case "db:migrate":
      return runDbMigrateCommand(args, {
        defaultPath: DEFAULT_DB_PATH,
        migrate: (path) => openMigratedDb(path).$client.close(),
        out,
      });
    default:
      out(`使い方: pnpm cli <${COMMANDS.join("|")}> ...`);
      return command === undefined ? 0 : 2;
  }
}

process.exitCode = await main();
