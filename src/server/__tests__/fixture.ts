// server の契約テストの部品。app のフェイク（メモリ上の repo、決まった値を返す LLM）で、架空の起点2人の調査まで済ませる。
// 人物・作品・本文はすべて架空
import type { Hono } from "hono";
import type { z } from "zod";
import {
  fakeLlm,
  fakePages,
  fakeWikidata,
  MUSICIAN,
  NOVELIST,
  testDeps,
  wd,
} from "../../app/__tests__/fakes.ts";
import type { StructuredRequest } from "../../app/ports/llm.ts";
import type { WikidataClient } from "../../app/ports/wikidata.ts";
import { addSeed, ensureEntityFromWikidata } from "../../app/usecases/entities.ts";
import { InvestigationQueue } from "../../app/usecases/job-queue.ts";
import { type AppSettings, settingsBacked } from "../../app/usecases/settings.ts";
import type { ExtractedStatement } from "../../domain/statement.ts";
import { createApp } from "../app.ts";
import type { ServerContext } from "../context.ts";

export const URL_A = "https://example.com/interview-morino";
export const ARTICLE_A = [
  "これは架空のインタビューです。",
  "森野：高校生のころ、川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました。",
  "森野：白石港さんの曲は、朝の支度のあいだにずっと流しています。",
  "森野：去年読んだ、謎野ペン太さんの短編も好きでした。",
].join("\n");
export const ARTICLE_B = [
  "これは架空の対談です。",
  "灰谷：川辺みどりさんの本は、昔からずっと好きで読んでいます。",
  "灰谷：白石港さんの曲が大好きです。",
].join("\n");
/** まだ調べていない、架空の3つめの記事（POST /api/investigations で使う） */
export const URL_C = "https://example.com/essay-morino";
export const ARTICLE_C = ["これは架空のエッセイです。", "森野：白石港さんの曲が好きです。"].join(
  "\n",
);

const st = (subject: string, object: string, quote: string, work: string | null = null) =>
  ({
    subject_name: subject,
    object_name: object,
    polarity: "likes",
    attribution: "self",
    quote,
    work_title: work,
    translation: null,
  }) satisfies ExtractedStatement;

const QUOTES: Record<string, ExtractedStatement[]> = {
  架空のインタビュー: [
    st(
      "森野しずく",
      "川辺みどり",
      "川辺みどりさんの『夜の温室』を読んで、いちばん好きな小説になりました",
      "夜の温室",
    ),
    st("森野", "白石港", "白石港さんの曲は、朝の支度のあいだにずっと流しています"),
    st("森野", "謎野ペン太", "謎野ペン太さんの短編も好きでした"),
  ],
  架空の対談: [
    st("灰谷", "川辺みどり", "川辺みどりさんの本は、昔からずっと好きで読んでいます"),
    st("灰谷ルカ", "白石港", "白石港さんの曲が大好きです"),
  ],
  架空のエッセイ: [st("森野", "白石港", "白石港さんの曲が好きです")],
};

const byArticle = (request: StructuredRequest) =>
  Object.entries(QUOTES).flatMap(([mark, quotes]) => (request.user.includes(mark) ? quotes : []));

export const QID = {
  morino: "Q900001",
  haitani: "Q900002",
  kawabe: "Q900010",
  shiraishi: "Q900012",
  poet: "Q900030",
  greenhouse: "Q900020",
  harborSong: "Q900021",
  otherNovel: "Q900022",
} as const;

const WIKIDATA = fakeWikidata(
  [
    wd(QID.kawabe, "川辺みどり", { occupations: [NOVELIST] }),
    wd(QID.shiraishi, "白石港", { occupations: [MUSICIAN], notableWorks: [QID.harborSong] }),
    wd(QID.poet, "架空の詩人"),
    wd(QID.greenhouse, "夜の温室", {
      instanceOf: ["Q7725634"],
      creators: [{ role: "author", qid: QID.kawabe }],
    }),
    wd(QID.harborSong, "港の歌", { instanceOf: ["Q7366"] }),
    wd(QID.otherNovel, "ほかの人の小説", { instanceOf: ["Q7725634"] }),
  ],
  { 川辺みどり: [QID.kawabe], 白石港: [QID.shiraishi], 架空の詩人: [QID.poet] },
);

/** down にすると、すべての呼び出しが失敗する Wikidata */
export function switchableWikidata(inner: WikidataClient): WikidataClient & { down: boolean } {
  const guard = <T>(call: () => Promise<T>): Promise<T> =>
    client.down ? Promise.reject(new Error("Wikidata に接続できません（テスト）")) : call();
  const client = {
    down: false,
    searchEntities: (q: string, o: Parameters<WikidataClient["searchEntities"]>[1]) =>
      guard(() => inner.searchEntities(q, o)),
    getEntities: (qids: string[]) => guard(() => inner.getEntities(qids)),
    listWorksOf: (qid: string) => guard(() => inner.listWorksOf(qid)),
  };
  return client;
}

export const DEFAULTS: AppSettings = {
  model: "claude-haiku-5-5",
  yenPerUsd: 150,
  monthlyLimitYen: 500,
  showPastLike: false,
  bookLink: "amazon",
  musicLink: "spotify",
  filmLink: null,
};

export async function serverFixture(options: { llmReady?: string | null } = {}) {
  const wikidata = switchableWikidata(WIKIDATA);
  const base = testDeps({
    llm: fakeLlm(byArticle),
    pages: fakePages({
      [URL_A]: { title: "架空のインタビュー", text: ARTICLE_A },
      [URL_C]: { title: "架空のエッセイ", text: ARTICLE_C },
    }),
    wikidata,
  });
  const inv = settingsBacked(
    base,
    DEFAULTS,
    { "claude-haiku-5-5": base.settings.price },
    base.settings.maxOutputTokens,
  );
  const morino = addSeed(inv, ensureEntityFromWikidata(inv, wd(QID.morino, "森野しずく")).id);
  const haitani = addSeed(inv, ensureEntityFromWikidata(inv, wd(QID.haitani, "灰谷ルカ")).id);
  const queue = new InvestigationQueue(inv);
  queue.submit({ entityId: morino.id, sources: [{ kind: "url", url: URL_A }] });
  queue.submit({
    entityId: haitani.id,
    sources: [{ kind: "paste", text: ARTICLE_B, label: "架空の対談" }],
  });
  await queue.drain();

  const ctx: ServerContext = {
    inv,
    queue,
    defaults: DEFAULTS,
    knownModels: ["claude-haiku-5-5"],
    llmReady: () => options.llmReady ?? null,
    // app.request() の URL は http://localhost/...
    access: { hosts: ["localhost"], origins: ["http://localhost"] },
  };
  const app = createApp(ctx);
  const entity = (qid: string) => {
    const e = inv.repo.findEntityByQid(qid);
    if (!e) throw new Error(`${qid} がありません`);
    return e;
  };
  return { app, ctx, inv, base, wikidata, queue, morino, haitani, entity };
}

export type Reply = { status: number; json: unknown };

export async function call(
  app: Hono,
  method: string,
  path: string,
  body?: unknown,
): Promise<Reply> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers = { "content-type": "application/json" };
  }
  const res = await app.request(path, init);
  return { status: res.status, json: await res.json() };
}

/** contract のスキーマで検証して返す（余計な項目や足りない項目があれば失敗する） */
export function shaped<S extends z.ZodType>(schema: S, reply: Reply, status = 200): z.infer<S> {
  if (reply.status !== status) {
    throw new Error(`HTTP ${reply.status}（期待は ${status}）: ${JSON.stringify(reply.json)}`);
  }
  return schema.parse(reply.json);
}
