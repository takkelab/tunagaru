// 設定（docs/spec/screens.md#s8-予算と設定）。DB には変えた項目だけを持ち、ない項目は既定値（.env と shared/config）を使う
import type { BudgetSettings } from "../../domain/budget.ts";
import type { ModelPrice } from "../../domain/cost.ts";
import { AppError } from "../errors.ts";
import type { Clock } from "../ports/clock.ts";
import type { SettingRepo } from "../ports/settings.ts";
import type { ExtractionSettings } from "./extract.ts";

export type AppSettings = {
  model: string;
  yenPerUsd: number;
  monthlyLimitYen: number;
  showPastLike: boolean;
  /** 外部リンクの店・配信サービス（本・マンガ、音楽、映画）。選べる値はステップ7で決める */
  bookLink: string | null;
  musicLink: string | null;
  filmLink: string | null;
};

const KEY = "app";

type FieldCheck = (v: unknown) => boolean;
const positive: FieldCheck = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const nullableText: FieldCheck = (v) => v === null || (typeof v === "string" && v.length > 0);
const CHECKS: Record<keyof AppSettings, FieldCheck> = {
  model: (v) => typeof v === "string" && v.length > 0,
  yenPerUsd: positive,
  monthlyLimitYen: positive,
  showPastLike: (v) => typeof v === "boolean",
  bookLink: nullableText,
  musicLink: nullableText,
  filmLink: nullableText,
};

/** 保存済みの値のうち、形の正しい項目だけ（壊れた値や古い項目は無視して既定値に戻す） */
function storedOverrides(repo: SettingRepo): Partial<AppSettings> {
  const json = repo.getSetting(KEY);
  if (json === null) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return {};
  }
  if (typeof raw !== "object" || raw === null) return {};
  const out: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(CHECKS)) {
    const value = (raw as Record<string, unknown>)[key];
    if (value !== undefined && check(value)) out[key] = value;
  }
  return out as Partial<AppSettings>;
}

export function loadSettings(repo: SettingRepo, defaults: AppSettings): AppSettings {
  return { ...defaults, ...storedOverrides(repo) };
}

/** 変えた項目を保存する。モデルは単価を持っているものだけ選べる */
export function saveSettings(
  deps: { repo: SettingRepo; clock: Clock },
  defaults: AppSettings,
  patch: Partial<AppSettings>,
  knownModels: readonly string[],
): AppSettings {
  if (patch.model !== undefined && !knownModels.includes(patch.model)) {
    throw new AppError(
      "validation",
      `モデル ${patch.model} は選べません（${knownModels.join("・")} のどれか）`,
    );
  }
  for (const [key, value] of Object.entries(patch)) {
    const check = CHECKS[key as keyof AppSettings];
    if (!check?.(value)) throw new AppError("validation", `設定 ${key} の値が不正です`);
  }
  const next = { ...storedOverrides(deps.repo), ...patch };
  deps.repo.setSetting(KEY, JSON.stringify(next), deps.clock.now().toISOString());
  return { ...defaults, ...next };
}

/**
 * 設定を DB から読む調査の部品。モデルと予算は、使うたびに今の設定から作る
 * （server で設定を変えたら、次のジョブから効くように）
 */
export function settingsBacked<T extends { repo: SettingRepo }>(
  base: T,
  defaults: AppSettings,
  prices: Readonly<Record<string, ModelPrice>>,
  maxOutputTokens: number,
): T & { settings: ExtractionSettings; budget: BudgetSettings } {
  const current = () => loadSettings(base.repo, defaults);
  return Object.defineProperties(base, {
    settings: {
      enumerable: true,
      get(): ExtractionSettings {
        const { model } = current();
        const price = prices[model] ?? prices[defaults.model];
        if (!price) throw new Error(`モデル ${model} の単価が設定にありません`);
        return { model, maxOutputTokens, price };
      },
    },
    budget: {
      enumerable: true,
      get(): BudgetSettings {
        const s = current();
        return { monthlyLimitYen: s.monthlyLimitYen, yenPerUsd: s.yenPerUsd };
      },
    },
  }) as T & { settings: ExtractionSettings; budget: BudgetSettings };
}
