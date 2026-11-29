// DB のテストで使う部品（架空の Wikidata、固定の時計と連番の ID、架空の本文と「好き」）。
// adapters 同士は import できない（R3）ので、clock と id のアダプタは使わずにここで作る

import type { Clock } from "../../app/ports/clock.ts";
import type { IdGenerator } from "../../app/ports/ids.ts";
import type { Repo, SourceDocRecord } from "../../app/ports/repo.ts";
import type { WikidataClient, WikidataEntity } from "../../app/ports/wikidata.ts";
import { sha256Hex } from "../../domain/hash/sha256.ts";
import { ID_PREFIXES } from "../../domain/ids.ts";
import type { LocatedQuote } from "../../domain/quote/locate.ts";
import { normalize } from "../../domain/quote/normalize.ts";
import type { ExtractedStatement, Polarity } from "../../domain/statement.ts";
import { type Db, openMigratedDb } from "./open.ts";
import { sqliteRepo } from "./repo.ts";

/** app の LocatedStatement と同じ形（adapters は app/usecases を import できないため、ここで組み立てる） */
export type LocatedStatement = Omit<ExtractedStatement, "quote"> & { evidence: LocatedQuote };

export const NOVELIST = "Q6625963";
export const MUSICIAN = "Q639669";
export const ACTOR = "Q33999";
export const FILM_DIRECTOR = "Q2526255";
export const HUMAN = "Q5";
export const NOVEL = "Q7725634";
export const FILM = "Q11424";

/** 架空の Wikidata の主体 */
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

/**
 * 架空の Wikidata。search は「検索語 → QID の一覧」（日本語と英語で同じ結果を返す）。
 * unavailable にすると、すべての呼び出しが失敗する
 */
export function fakeWikidata(
  entities: readonly WikidataEntity[],
  search: Record<string, readonly string[]>,
  options: { unavailable?: boolean } = {},
): WikidataClient & { calls: string[] } {
  const calls: string[] = [];
  const fail = () => {
    if (options.unavailable) throw new Error("Wikidata に接続できません（テスト）");
  };
  return {
    calls,
    async searchEntities(query, { language }) {
      calls.push(`search:${language}:${query}`);
      fail();
      return (search[query] ?? []).map((qid) => ({
        qid,
        label: null,
        description: null,
        matchedText: query,
      }));
    },
    async getEntities(qids) {
      calls.push(`get:${qids.join(",")}`);
      fail();
      return entities.filter((e) => qids.includes(e.qid));
    },
    async listWorksOf() {
      return [];
    },
  };
}

export const fixedClock = (iso = "2026-11-29T00:00:00.000Z"): Clock => ({
  now: () => new Date(iso),
});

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

export type TestContext = {
  db: Db;
  repo: Repo;
  ids: IdGenerator;
  clock: Clock;
  wikidata: WikidataClient & { calls: string[] };
};

/** メモリ上の SQLite にマイグレーションを当て、架空の Wikidata と組み合わせる */
export function testContext(wikidata = fakeWikidata([], {})): TestContext {
  const db = openMigratedDb(":memory:");
  return { db, repo: sqliteRepo(db), ids: sequentialIds(), clock: fixedClock(), wikidata };
}

/** 架空の本文の記録（本文そのものは保存しない） */
export function addSourceDoc(ctx: TestContext, url = "https://example.com/synthetic"): string {
  const doc: SourceDocRecord = {
    id: ctx.ids.newId("sourceDoc"),
    kind: "url",
    url,
    videoId: null,
    foundBy: "manual",
    title: "架空のインタビュー",
    lang: "ja",
    contentHash: sha256Hex(url),
    textPath: "data/texts/synthetic.txt",
    timelinePath: null,
    fetchedAt: "2026-11-29T00:00:00.000Z",
  };
  ctx.repo.insertSourceDoc(doc);
  return doc.id;
}

/** 照合を通った架空の「好き」。quote は本文側の文字列とみなす */
export function statement(
  objectName: string,
  quote: string,
  extra: { polarity?: Polarity; workTitle?: string | null; spanStart?: number } = {},
): LocatedStatement {
  const spanStart = extra.spanStart ?? 0;
  return {
    subject_name: "（調べた起点）",
    object_name: objectName,
    polarity: extra.polarity ?? "likes",
    attribution: "self",
    work_title: extra.workTitle ?? null,
    translation: null,
    evidence: {
      ok: true,
      match: "exact",
      similarity: 1,
      spanStart,
      spanEnd: spanStart + quote.length,
      text: quote,
      clipped: false,
      quoteHash: sha256Hex(normalize(quote).text),
    },
  };
}
