// 抽出した発言の列挙値と、極性の表示ルール（docs/spec/data.md#列挙値、ADR 0010）

export const POLARITIES = [
  "likes",
  "influenced_by",
  "past_like",
  "dislikes",
  "denies_influence",
] as const;
export type Polarity = (typeof POLARITIES)[number];

export const ATTRIBUTIONS = ["self", "third_party"] as const;
export type Attribution = (typeof ATTRIBUTIONS)[number];

/** LLMの構造化出力の1件（docs/spec/data.md#引用照合）。スキーマは src/shared/contract/ に置く */
export type ExtractedStatement = {
  subject_name: string;
  object_name: string;
  polarity: Polarity;
  attribution: Attribution;
  /** 本文中の位置を探す手がかり。保存しない */
  quote: string;
  work_title: string | null;
  translation: string | null;
};

export type ExtractionOutput = { statements: ExtractedStatement[] };

export type PolarityDisplayOptions = {
  /** 設定で「昔は好きだった」も出すか（既定は出さない） */
  includePastLike: boolean;
};

/** 一覧と棚に出す極性か。否定（dislikes・denies_influence）は分類して保存するが、出さない */
export function isShownPolarity(polarity: Polarity, options: PolarityDisplayOptions): boolean {
  switch (polarity) {
    case "likes":
    case "influenced_by":
      return true;
    case "past_like":
      return options.includePastLike;
    case "dislikes":
    case "denies_influence":
      return false;
  }
}
