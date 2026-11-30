// 調査する出典の本文を用意する（docs/spec/data.md#キャッシュ）。
// URL は30日以内に取ったものがあれば取り直さない。本文はファイル（data/texts/）にだけ保存し、DB とジョブには入れない
import { sha256Hex } from "../../domain/hash/sha256.ts";
import { guessLang, isFreshFetch, textPathOf } from "../../domain/source-doc.ts";
import type { Clock } from "../ports/clock.ts";
import type { IdGenerator } from "../ports/ids.ts";
import type { TextStore } from "../ports/jobs.ts";
import type { PageFetcher } from "../ports/page-fetcher.ts";
import type { Repo, SourceDocRecord } from "../ports/repo.ts";

/** 調査に渡す出典（docs/spec/api.md の Source のうち、試作品で扱うもの） */
export type InvestigationSource =
  | { kind: "url"; url: string }
  | {
      kind: "paste";
      text: string;
      label?: string | null | undefined;
      url?: string | null | undefined;
    };

/** ジョブに保存する形。貼り付けの本文は先にファイルに保存し、ハッシュだけを持つ */
export type JobSource =
  | { kind: "url"; url: string }
  | { kind: "paste"; contentHash: string; label: string | null; url: string | null };

export type SourceDeps = {
  repo: Repo;
  ids: IdGenerator;
  clock: Clock;
  pages: PageFetcher;
  texts: TextStore;
};

export type PreparedSource = {
  kind: "url" | "paste";
  url: string | null;
  title: string | null;
  lang: string;
  body: string;
  contentHash: string;
  /** 同じ本文の記録がすでにあれば、それを使う（根拠を重ねないため） */
  existing: SourceDocRecord | null;
  /** URL をキャッシュから読んだ（取り直さなかった） */
  fromCache: boolean;
};

export type PrepareResult = { ok: true; source: PreparedSource } | { ok: false; message: string };

/** 表示用の出典の名前 */
export function describeSource(source: InvestigationSource | JobSource): string {
  if (source.kind === "url") return source.url;
  return source.label ?? source.url ?? "貼り付けた本文";
}

/** 貼り付けの本文をファイルに保存し、ジョブに保存する形にする */
export function toJobSource(
  deps: Pick<SourceDeps, "texts">,
  source: InvestigationSource,
): JobSource {
  if (source.kind === "url") return source;
  const contentHash = sha256Hex(source.text);
  deps.texts.write(textPathOf(contentHash), source.text);
  return { kind: "paste", contentHash, label: source.label ?? null, url: source.url ?? null };
}

/** 本文を用意する。ネットワークは使うが、DB には書かない（--dry-run でも使う） */
export async function prepareSource(
  deps: SourceDeps,
  source: InvestigationSource | JobSource,
): Promise<PrepareResult> {
  if (source.kind === "paste") {
    const body = "text" in source ? source.text : deps.texts.read(textPathOf(source.contentHash));
    if (body === null) return { ok: false, message: "貼り付けた本文のファイルが見つかりません" };
    return {
      ok: true,
      source: build(deps, "paste", source.url ?? null, source.label ?? null, null, body, false),
    };
  }

  const cached = deps.repo.findLatestSourceDocByUrl(source.url);
  if (cached && isFreshFetch(Date.parse(cached.fetchedAt), deps.clock.now().getTime())) {
    const body = deps.texts.read(cached.textPath);
    if (body !== null) {
      return { ok: true, source: { ...fromDoc(cached, body), fromCache: true } };
    }
  }
  const fetched = await deps.pages.fetchPage(source.url);
  if (!fetched.ok) {
    return {
      ok: false,
      message: `記事を取れませんでした（${fetched.reason}: ${fetched.message}）`,
    };
  }
  const { page } = fetched;
  return {
    ok: true,
    source: build(deps, "url", source.url, page.title, page.lang, page.text, false),
  };
}

function build(
  deps: SourceDeps,
  kind: "url" | "paste",
  url: string | null,
  title: string | null,
  lang: string | null,
  body: string,
  fromCache: boolean,
): PreparedSource {
  const contentHash = sha256Hex(body);
  return {
    kind,
    url,
    title,
    lang: normalizeLang(lang) ?? guessLang(body),
    body,
    contentHash,
    existing: deps.repo.findSourceDocByContent(contentHash, url),
    fromCache,
  };
}

function fromDoc(doc: SourceDocRecord, body: string): Omit<PreparedSource, "fromCache"> {
  return {
    kind: doc.kind === "paste" ? "paste" : "url",
    url: doc.url,
    title: doc.title,
    lang: doc.lang,
    body,
    contentHash: doc.contentHash,
    existing: doc,
  };
}

/** "ja-JP" → "ja"。空なら null */
function normalizeLang(lang: string | null): string | null {
  const base = lang?.trim().toLowerCase().split("-")[0];
  return base ? base : null;
}

/** 本文の記録を保存する（すでにあればそれを返す）。本文はファイルに書く */
export function persistSource(deps: SourceDeps, source: PreparedSource): SourceDocRecord {
  if (source.existing) return source.existing;
  const doc: SourceDocRecord = {
    id: deps.ids.newId("sourceDoc"),
    kind: source.kind,
    url: source.url,
    videoId: null,
    foundBy: "manual",
    title: source.title,
    lang: source.lang,
    contentHash: source.contentHash,
    textPath: textPathOf(source.contentHash),
    timelinePath: null,
    fetchedAt: deps.clock.now().toISOString(),
  };
  deps.texts.write(doc.textPath, source.body);
  deps.repo.insertSourceDoc(doc);
  return doc;
}
