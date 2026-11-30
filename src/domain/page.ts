// 一覧のカーソル方式のページング（docs/spec/api.md#共通）。カーソルは「次に返す位置」を10進で表した文字列
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 50;

export type Page<T> = { items: T[]; nextCursor: string | null };

/** カーソルを位置にする。形が正しくなければ null */
export function parseCursor(cursor: string | undefined): number | null {
  if (cursor === undefined || cursor === "") return 0;
  return /^(0|[1-9]\d{0,8})$/.test(cursor) ? Number(cursor) : null;
}

/** 件数の指定を確かめる。省略なら既定値、範囲外なら null */
export function parseLimit(limit: string | undefined, max = MAX_PAGE_LIMIT): number | null {
  if (limit === undefined || limit === "") return Math.min(DEFAULT_PAGE_LIMIT, max);
  if (!/^[1-9]\d*$/.test(limit)) return null;
  const n = Number(limit);
  return n <= max ? n : null;
}

/** 並べ終わった一覧から1ページを切り出す */
export function paginate<T>(items: readonly T[], offset: number, limit: number): Page<T> {
  const end = offset + limit;
  return {
    items: items.slice(offset, end),
    nextCursor: end < items.length ? String(end) : null,
  };
}
