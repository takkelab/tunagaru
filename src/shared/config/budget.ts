// 予算と API キーの設定（docs/spec/data.md#予算、ADR 0007）。環境変数は .env から読む（.env は gitignore）
import { existsSync } from "node:fs";
import { z } from "zod";
import { YEN_PER_USD } from "./extraction.ts";

/** 月の上限の初期値（円） */
export const DEFAULT_MONTHLY_BUDGET_YEN = 500;

const envSchema = z.object({
  MONTHLY_BUDGET_YEN: z.coerce.number().positive().default(DEFAULT_MONTHLY_BUDGET_YEN),
  YEN_PER_USD: z.coerce.number().positive().default(YEN_PER_USD),
});

export type BudgetConfig = { monthlyLimitYen: number; yenPerUsd: number };

/** 作業フォルダの .env があれば読み込む（すでにある環境変数は上書きしない） */
export function loadDotEnv(path = ".env"): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

export function loadBudgetConfig(
  env: Record<string, string | undefined> = process.env,
): BudgetConfig {
  const parsed = envSchema.safeParse({
    MONTHLY_BUDGET_YEN: env.MONTHLY_BUDGET_YEN || undefined,
    YEN_PER_USD: env.YEN_PER_USD || undefined,
  });
  if (!parsed.success) {
    throw new Error(
      `予算の設定が不正です（.env の MONTHLY_BUDGET_YEN・YEN_PER_USD）: ${parsed.error.message}`,
    );
  }
  return { monthlyLimitYen: parsed.data.MONTHLY_BUDGET_YEN, yenPerUsd: parsed.data.YEN_PER_USD };
}

/** ANTHROPIC_API_KEY。なければ null（LLM を呼ぶ直前に確かめる） */
export function anthropicApiKey(
  env: Record<string, string | undefined> = process.env,
): string | null {
  return env.ANTHROPIC_API_KEY?.trim() || null;
}
