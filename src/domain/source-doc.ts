// 本文（source_doc）の種類と、見つけ方（docs/spec/data.md#テーブル）
export const SOURCE_DOC_KINDS = ["url", "paste", "transcript", "wikipedia"] as const;
export type SourceDocKind = (typeof SOURCE_DOC_KINDS)[number];

export const FOUND_BY = ["manual", "search"] as const;
export type FoundBy = (typeof FOUND_BY)[number];

/** 同じURLの記事を再取得しない日数（docs/spec/data.md#キャッシュ） */
export const REFETCH_AFTER_DAYS = 30;

/** 本文のキャッシュのパス（gitignore の data/ の下） */
export function textPathOf(contentHash: string): string {
  return `data/texts/${contentHash}.txt`;
}

/** 抽出の出力（照合前の statements）のキャッシュのパス。キャッシュの再利用で、もう一度照合と保存をするため */
export function runOutputPathOf(runId: string): string {
  return `data/runs/${runId}.json`;
}

/** 前回の取得から REFETCH_AFTER_DAYS 日以内なら、取り直さない */
export function isFreshFetch(fetchedAtMs: number, nowMs: number): boolean {
  return nowMs - fetchedAtMs < REFETCH_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

/** 言語の推定（ページの lang がないときと、貼り付けのとき）。かなを含めば日本語、なければ英語 */
export function guessLang(text: string): "ja" | "en" {
  return /[぀-ヿ]/.test(text) ? "ja" : "en";
}
