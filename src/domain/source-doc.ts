// 本文（source_doc）の種類と、見つけ方（docs/spec/data.md#テーブル）
export const SOURCE_DOC_KINDS = ["url", "paste", "transcript", "wikipedia"] as const;
export type SourceDocKind = (typeof SOURCE_DOC_KINDS)[number];

export const FOUND_BY = ["manual", "search"] as const;
export type FoundBy = (typeof FOUND_BY)[number];
