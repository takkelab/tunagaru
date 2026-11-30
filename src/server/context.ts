// ルートが受け取る部品（composition root の main.ts が組み立てる。テストではフェイクを入れる）
import type { Context } from "hono";
import type { z } from "zod";
import type { InvestigationDeps } from "../app/usecases/investigate.ts";
import type { InvestigationQueue } from "../app/usecases/job-queue.ts";
import { type AppSettings, loadSettings } from "../app/usecases/settings.ts";
import type { AccessPolicy } from "./guard.ts";

export type ServerContext = {
  /** モデルと予算は、今の設定から読む（settingsBacked） */
  inv: InvestigationDeps;
  queue: InvestigationQueue;
  defaults: AppSettings;
  /** 単価を持っているモデル（設定で選べるもの） */
  knownModels: readonly string[];
  /** LLM を呼べるか。呼べなければ理由（API キーがないなど） */
  llmReady(): string | null;
  /** 受け付ける Host と Origin（guard.ts） */
  access: AccessPolicy;
};

export const currentSettings = (ctx: ServerContext): AppSettings =>
  loadSettings(ctx.inv.repo, ctx.defaults);

/** contract のスキーマの形で返す（型で形を確かめる。実行時の検証は契約テストで行う） */
export function send<S extends z.ZodType>(
  c: Context,
  _schema: S,
  body: z.infer<S>,
  status: 200 | 201 | 202 = 200,
): Response {
  return c.json(body as object, status);
}
