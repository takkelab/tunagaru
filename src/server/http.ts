// HTTP の部品（docs/spec/api.md#共通）。入力の検証、ページングの読み取り、エラーの形
import type { Context } from "hono";
import type { z } from "zod";
import { AppError } from "../app/errors.ts";
import { parseCursor, parseLimit } from "../domain/page.ts";
import { type ApiErrorCode, ERROR_STATUS } from "../shared/contract/index.ts";

export function errorBody(code: ApiErrorCode, message: string) {
  return { error: { code, message } };
}

export function errorResponse(c: Context, code: ApiErrorCode, message: string): Response {
  return c.json(errorBody(code, message), ERROR_STATUS[code]);
}

/** ユースケースの例外を、エラーの形にする。想定外の例外は internal（500）にする */
export function toErrorResponse(c: Context, e: unknown): Response {
  if (e instanceof AppError) return errorResponse(c, e.code, e.message);
  const message = e instanceof Error ? e.message : String(e);
  return errorResponse(c, "internal", `サーバーの内部で失敗しました（${message}）`);
}

function issues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "(全体)"}: ${i.message}`)
    .join("; ");
}

export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new AppError("validation", `入力が不正です（${issues(result.error)}）`);
  return result.data;
}

/** JSON の本文を読み、スキーマで検証する */
export async function readBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    throw new AppError("validation", "本文が JSON ではありません");
  }
  return parseWith(schema, value);
}

export function readPage(c: Context, maxLimit?: number): { offset: number; limit: number } {
  const offset = parseCursor(c.req.query("cursor"));
  if (offset === null) throw new AppError("validation", "cursor が不正です");
  const limit = parseLimit(c.req.query("limit"), maxLimit);
  if (limit === null) throw new AppError("validation", "limit が不正です");
  return { offset, limit };
}

/** ?includePastLike=true|false。省略なら設定の値 */
export function readPastLike(c: Context, fallback: boolean): boolean {
  const value = c.req.query("includePastLike");
  if (value === undefined || value === "") return fallback;
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  throw new AppError("validation", "includePastLike は true か false にしてください");
}
