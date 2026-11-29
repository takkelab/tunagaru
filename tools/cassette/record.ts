// 録画の本体（pnpm cassette:record）。実APIを呼ぶ fetch を包み、リクエストと応答を cassette に保存する。
// - 許可リスト外のホストは、--local（test/fixtures/local/。gitignore）のときだけ録画できる（ADR 0019）
// - 秘密情報のヘッダーとクエリは、保存する前に除去する（redact）
// - コミットする cassette は、test/fixtures/PROVENANCE.json に出どころを登録する
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  assertRecordable,
  type Cassette,
  cassettePath,
  type FetchLike,
  type Interaction,
  redact,
} from "./cassette.ts";

export type Scenario = (
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
) => Promise<unknown>;

export type RecordOptions = {
  name: string;
  scenario: Scenario;
  realFetch: FetchLike;
  local?: boolean;
  root: string;
  /** 取得日（YYYY-MM-DD） */
  today: string;
};

/** 保存しない応答ヘッダー（本文はデコード済みで保存するため） */
const DROP_RESPONSE_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding"]);
const NULL_BODY_STATUS = new Set([101, 204, 205, 304]);

export async function recordCassette(
  options: RecordOptions,
): Promise<{ path: string; cassette: Cassette }> {
  const local = options.local ?? false;
  const interactions: Interaction[] = [];
  const recordingFetch = async (input: string, init?: RequestInit): Promise<Response> => {
    assertRecordable(input, { local });
    if (new URL(input).hostname === "api.anthropic.com") {
      throw new Error(
        "Anthropic の録画は、予算の確認と cost_ledger への記録を入れてから行います（docs/spec/testing.md#録画再生cassette）。",
      );
    }
    const res = await options.realFetch(input, init);
    const body = await res.text();
    const headers = Object.fromEntries(
      [...res.headers.entries()].filter(([k]) => !DROP_RESPONSE_HEADERS.has(k.toLowerCase())),
    );
    interactions.push(
      redact({
        request: {
          method: (init?.method ?? "GET").toUpperCase(),
          url: input,
          headers: Object.fromEntries(new Headers(init?.headers).entries()),
          body: typeof init?.body === "string" ? init.body : null,
        },
        response: { status: res.status, headers, body },
      }),
    );
    return new Response(NULL_BODY_STATUS.has(res.status) ? null : body, {
      status: res.status,
      headers,
    });
  };

  await options.scenario(recordingFetch);
  if (interactions.length === 0)
    throw new Error("リクエストが1つもありませんでした。録画するものがありません。");

  const cassette: Cassette = { version: 1, interactions };
  const path = cassettePath(options.name, { local, root: options.root });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(cassette, null, 2)}\n`);
  if (!local)
    registerProvenance(
      options.root,
      `cassettes/${options.name}.json`,
      provenanceOf(cassette, options.today),
    );
  return { path, cassette };
}

/** cassette の中身から出どころを決める。robots.txt 以外のリクエストのホストで判定する */
export function provenanceOf(cassette: Cassette, today: string): Record<string, string> {
  const main = cassette.interactions.filter(
    (it) => !new URL(it.request.url).pathname.endsWith("/robots.txt"),
  );
  const hosts = new Set(main.map((it) => new URL(it.request.url).hostname));
  const sources = new Set(
    [...hosts].map((h) =>
      /wikidata\.org$/.test(h) ? "wikidata" : /wikipedia\.org$/.test(h) ? "wikipedia" : h,
    ),
  );
  const first = main[0] ?? cassette.interactions[0];
  if (!first || sources.size !== 1) {
    throw new Error(
      `出どころを1つに決められません（${[...sources].join("、")}）。cassette を分けてください。`,
    );
  }
  const [source] = [...sources];
  if (source === "wikidata") {
    return { source, url: first.request.url, retrieved: today, license: "CC0 1.0" };
  }
  if (source === "wikipedia") {
    const revision = first.response.body.match(/"wgRevisionId":(\d+)/)?.[1];
    if (!revision) throw new Error("Wikipedia の版（wgRevisionId）が応答に見つかりません。");
    return { source, url: first.request.url, revision, retrieved: today, license: "CC BY-SA 4.0" };
  }
  throw new Error(
    `ホスト ${source} の出どころは自動で登録できません。PROVENANCE.json に手で登録してください。`,
  );
}

function registerProvenance(root: string, rel: string, entry: Record<string, string>): void {
  const file = join(root, "test", "fixtures", "PROVENANCE.json");
  const registry = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")) as {
        version: number;
        files: Record<string, unknown>;
      })
    : { version: 1, files: {} };
  registry.files[rel] = entry;
  registry.files = Object.fromEntries(
    Object.entries(registry.files).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`);
}
