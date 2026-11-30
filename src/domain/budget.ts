// 予算の判定と「当月」の区切り（docs/spec/data.md#予算、ADR 0007・0025）。
// 時刻はエポックミリ秒で受け取る（domain は Date を使わない）。

/** 当月を区切るタイムゾーン（Asia/Tokyo）の UTC からのずれ。日本には夏時間がないので固定でよい */
export const TOKYO_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MonthRange = {
  /** "2026-11" の形 */
  label: string;
  /** 月の始まり（含む）と終わり（含まない）。エポックミリ秒 */
  startMs: number;
  endMs: number;
};

/** 1970-01-01 からの日数 → 年月日（Howard Hinnant の civil_from_days） */
function civilFromDays(days: number): { y: number; m: number; d: number } {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: era * 400 + yoe + (m <= 2 ? 1 : 0), m, d };
}

/** 年月日 → 1970-01-01 からの日数（days_from_civil） */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** その時刻を含む、東京時間での月 */
export function tokyoMonthOf(epochMs: number): MonthRange {
  const { y, m } = civilFromDays(Math.floor((epochMs + TOKYO_OFFSET_MS) / DAY_MS));
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return {
    label: `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`,
    startMs: daysFromCivil(y, m, 1) * DAY_MS - TOKYO_OFFSET_MS,
    endMs: daysFromCivil(next.y, next.m, 1) * DAY_MS - TOKYO_OFFSET_MS,
  };
}

/** 比較のときに許す誤差（円） */
export const YEN_EPSILON = 1e-9;

export type BudgetSettings = {
  /** 月の上限（円） */
  monthlyLimitYen: number;
  /** 為替レート（円/$） */
  yenPerUsd: number;
};

/** 当月の残り（円）。使いすぎていれば負になる */
export function remainingYen(settledUsd: number, settings: BudgetSettings): number {
  return settings.monthlyLimitYen - settledUsd * settings.yenPerUsd;
}

/**
 * ジョブを始めてよいか（試作品での扱い。ジョブは1つずつ順に実行する）。
 * 当月のsettled合計 + 今回の見積もり <= 上限
 */
export function canStartJob(
  settledUsd: number,
  estimateUsd: number,
  settings: BudgetSettings,
): boolean {
  // ドルから円への換算の丸め誤差で、上限ちょうどの見積もりが弾かれないようにする
  return (settledUsd + estimateUsd) * settings.yenPerUsd <= settings.monthlyLimitYen + YEN_EPSILON;
}
