// app と cli のテストで使うフェイク（LLM・Wikidata・記事の取得・本文の保存・時計・ID）。本文と人物はすべて架空
import type { BudgetSettings } from "../../domain/budget.ts";
import { ID_PREFIXES } from "../../domain/ids.ts";
import type { ExtractedStatement, ExtractionOutput } from "../../domain/statement.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/ids.ts";
import type { TextStore } from "../ports/jobs.ts";
import type { LlmClient, OutputFormat, StructuredRequest } from "../ports/llm.ts";
import type { PageFetcher, PageFetchResult } from "../ports/page-fetcher.ts";
import type { WikidataClient, WikidataEntity } from "../ports/wikidata.ts";
import type { InvestigationDeps } from "../usecases/investigate.ts";
import { type MemoryRepo, memoryRepo } from "./memory-repo.ts";

export const NOVELIST = "Q6625963";
export const MUSICIAN = "Q639669";
export const HUMAN = "Q5";

export function wd(
  qid: string,
  ja: string,
  extra: Partial<Omit<WikidataEntity, "qid">> = {},
): WikidataEntity {
  return {
    qid,
    labels: { ja, en: null },
    descriptions: { ja: null, en: null },
    aliases: [],
    instanceOf: [HUMAN],
    occupations: [],
    creators: [],
    notableWorks: [],
    wikipediaTitles: { ja: null, en: null },
    ...extra,
  };
}

/** search は「検索語 → QID の一覧」（日本語と英語で同じ結果を返す） */
export function fakeWikidata(
  entities: readonly WikidataEntity[],
  search: Record<string, readonly string[]>,
): WikidataClient {
  return {
    async searchEntities(query) {
      return (search[query] ?? []).map((qid) => ({
        qid,
        label: null,
        description: null,
        matchedText: query,
      }));
    },
    async getEntities(qids) {
      return entities.filter((e) => qids.includes(e.qid));
    },
    async listWorksOf() {
      return [];
    },
  };
}

export type FakeLlm = LlmClient & { calls: StructuredRequest[] };

/**
 * 本文に含まれる語で応答を選ぶ LLM のフェイク。respond が Error を返したら、その呼び出しは失敗する。
 * 費用は1回 0.001 ドル（入力 5,000・出力 1,000 トークン相当）
 */
export function fakeLlm(
  respond: (request: StructuredRequest) => ExtractedStatement[] | Error | null,
): FakeLlm {
  const calls: StructuredRequest[] = [];
  return {
    calls,
    async structured(request) {
      calls.push(request);
      const out = respond(request);
      if (out instanceof Error) throw out;
      return {
        model: request.model,
        output: out === null ? null : { statements: out },
        stopReason: out === null ? "max_tokens" : "end_turn",
        usage: {
          inputTokens: 5000,
          outputTokens: 1000,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
        },
        costUsd: 0.001,
      };
    },
    async countTokens() {
      return 0;
    },
  };
}

/** 形だけを確かめる出力の検証（app は zod を使えない。本物は shared/contract） */
export const passThroughOutput: OutputFormat<ExtractionOutput> = {
  jsonSchema: { type: "object" },
  parse(value) {
    const ok =
      typeof value === "object" &&
      value !== null &&
      Array.isArray((value as ExtractionOutput).statements);
    return ok
      ? { ok: true, value: value as ExtractionOutput }
      : { ok: false, error: "statements がありません" };
  },
};

export function memoryTextStore(): TextStore & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    write: (path, text) => void files.set(path, text),
    read: (path) => files.get(path) ?? null,
  };
}

/** URL → 本文。載っていない URL は http_error */
export function fakePages(
  pages: Record<string, { title: string; text: string }>,
): PageFetcher & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async fetchPage(url): Promise<PageFetchResult> {
      calls.push(url);
      const page = pages[url];
      if (!page) return { ok: false, reason: "http_error", message: "404", status: 404 };
      return {
        ok: true,
        page: {
          url,
          title: page.title,
          lang: "ja",
          paragraphs: page.text.split("\n"),
          text: page.text,
        },
      };
    },
  };
}

export function movableClock(iso = "2026-11-29T00:00:00.000Z"): Clock & { set(iso: string): void } {
  let now = new Date(iso);
  return {
    now: () => new Date(now),
    set: (next) => {
      now = new Date(next);
    },
  };
}

export function sequentialIds(): IdGenerator {
  const counters = new Map<string, number>();
  return {
    newId(kind) {
      const n = (counters.get(kind) ?? 0) + 1;
      counters.set(kind, n);
      return `${ID_PREFIXES[kind]}_${String(n).padStart(4, "0")}`;
    },
  };
}

export const BUDGET: BudgetSettings = { monthlyLimitYen: 500, yenPerUsd: 150 };

export type TestDeps = InvestigationDeps & {
  repo: MemoryRepo;
  llm: FakeLlm;
  texts: ReturnType<typeof memoryTextStore>;
  pages: ReturnType<typeof fakePages>;
  clock: ReturnType<typeof movableClock>;
};

export function testDeps(
  parts: Partial<Pick<TestDeps, "llm" | "pages" | "wikidata" | "budget">> = {},
): TestDeps {
  return {
    repo: memoryRepo(),
    ids: sequentialIds(),
    clock: movableClock(),
    wikidata: parts.wikidata ?? fakeWikidata([], {}),
    pages: parts.pages ?? fakePages({}),
    texts: memoryTextStore(),
    llm: parts.llm ?? fakeLlm(() => []),
    output: passThroughOutput,
    settings: {
      model: "claude-haiku-5-5",
      maxOutputTokens: 1000,
      price: {
        inputPerMTok: 0.1,
        outputPerMTok: 0.5,
        cacheReadPerMTok: 0.1,
        cacheWritePerMTok: 0.125,
        longContext: null,
      },
    },
    budget: parts.budget ?? BUDGET,
  };
}
