// 設定のポート（docs/spec/screens.md#s8-予算と設定）。値は JSON の文字列で持ち、解釈は usecases/settings.ts で行う
export interface SettingRepo {
  /** なければ null */
  getSetting(key: string): string | null;
  setSetting(key: string, valueJson: string, updatedAt: string): void;
}
