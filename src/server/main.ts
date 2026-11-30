// server の composition root（docs/spec/architecture.md#層と依存の向き）。adapters を組み立てて、API を 127.0.0.1 で起動する
import { AnthropicLlmClient } from "../adapters/anthropic/client.ts";
import { systemClock } from "../adapters/clock/clock.ts";
import { DEFAULT_DB_PATH, FileTextStore, openMigratedDb, sqliteRepo } from "../adapters/db/repo.ts";
import { ulidGenerator } from "../adapters/id/ulid.ts";
import { networkFetch } from "../adapters/index.ts";
import { HttpPageFetcher } from "../adapters/web/page-fetcher.ts";
import { WikidataHttpClient } from "../adapters/wikidata/client.ts";
import { InvestigationQueue } from "../app/usecases/job-queue.ts";
import { settingsBacked } from "../app/usecases/settings.ts";
import { anthropicApiKey, loadDotEnv } from "../shared/config/budget.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS } from "../shared/config/extraction.ts";
import { MODEL_PRICES } from "../shared/config/models.ts";
import { defaultSettings } from "../shared/config/settings.ts";
import { extractionOutputJsonSchema, parseExtractionOutput } from "../shared/contract/index.ts";
import { createApp } from "./app.ts";
import { accessPolicyFor } from "./guard.ts";
import { DEFAULT_PORT, startServer } from "./serve.ts";

loadDotEnv();
const clock = systemClock;
const apiKey = anthropicApiKey();
const defaults = defaultSettings();
const inv = settingsBacked(
  {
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
  },
  defaults,
  MODEL_PRICES,
  EXTRACTION_MAX_OUTPUT_TOKENS,
);
const queue = new InvestigationQueue(inv);
const app = createApp({
  inv,
  queue,
  defaults,
  knownModels: Object.keys(MODEL_PRICES),
  access: accessPolicyFor(DEFAULT_PORT),
  llmReady: () =>
    apiKey ? null : "ANTHROPIC_API_KEY がありません。.env に書いてください（.env.example を参照）",
});

const recovered = queue.recoverInterrupted();
const server = await startServer(app, DEFAULT_PORT);
const lines = [`tunagaru API: http://${server.host}:${server.port}/api/health`];
if (recovered > 0) lines.push(`途中で終わっていたジョブ ${recovered} 件を failed にしました`);
if (!apiKey) lines.push("ANTHROPIC_API_KEY がないので、調査はできません（表示はできます）");
process.stdout.write(`${lines.join("\n")}\n`);
// 前のプロセスで queued のまま残ったジョブを実行する
queue.drain().catch(() => {});
