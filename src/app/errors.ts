// ユースケースが返す失敗の種類（docs/spec/api.md#共通）。server は code を HTTP の状態に、cli は表示に使う
export const APP_ERROR_CODES = [
  "validation",
  "not_found",
  "conflict",
  "budget_exceeded",
  "upstream_unavailable",
] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}

export const notFound = (message: string) => new AppError("not_found", message);
export const conflict = (message: string) => new AppError("conflict", message);

/** 外部（Wikidata など）の呼び出しの失敗を upstream_unavailable にする */
export async function upstream<T>(service: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof AppError) throw e;
    const detail = e instanceof Error ? e.message : String(e);
    throw new AppError("upstream_unavailable", `${service}に接続できません（${detail}）`);
  }
}
