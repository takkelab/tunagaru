// synthetic の Anthropic cassette を作る。SDK が実際に送るリクエストを偽の fetch で受け取り、手で書いた応答と組にする。
// SDK を更新して本文の形が変わったら作り直す: node tools/cassette/make-anthropic-synthetic.ts
// 録画のときの composition root と同じく、ここだけが adapters を組み立てる（R5。src のテストからは import しない）
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AnthropicLlmClient } from "../../src/adapters/anthropic/client.ts";
import { MODEL_PRICES } from "../../src/shared/config/models.ts";
import { SYNTHETIC_NAME, syntheticRequest, syntheticResponseBody } from "./anthropic-synthetic.ts";
import { type Cassette, type Interaction, redact } from "./cassette.ts";

/** SDK が送るリクエストを受け取り、手で書いた応答と組にして cassette にする */
export async function buildSyntheticCassette(): Promise<Cassette> {
  const interactions: Interaction[] = [];
  const body = syntheticResponseBody();
  const client = new AnthropicLlmClient({
    apiKey: "placeholder",
    prices: MODEL_PRICES,
    maxRetries: 0,
    fetchImpl: async (url, init) => {
      const headers = Object.fromEntries(
        [...new Headers(init?.headers).entries()].filter(
          ([k]) => !k.startsWith("x-stainless") && k !== "user-agent",
        ),
      );
      interactions.push(
        redact({
          request: { method: init?.method ?? "GET", url, headers, body: String(init?.body) },
          response: { status: 200, headers: { "content-type": "application/json" }, body },
        }),
      );
      return new Response(body, { headers: { "content-type": "application/json" } });
    },
  });
  await client.structured(syntheticRequest());
  return { version: 1, interactions };
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const path = join(
    import.meta.dirname,
    "..",
    "..",
    "test",
    "fixtures",
    "cassettes",
    `${SYNTHETIC_NAME}.json`,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(await buildSyntheticCassette(), null, 2)}\n`);
  console.log(`作りました: ${path}`);
}
