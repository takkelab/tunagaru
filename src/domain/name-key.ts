// 名寄せで名前と題名を比べるための正規化（docs/spec/data.md#名寄せ）。
// 「正規化後の名前と完全一致」の「正規化」はここで決める。表記揺れのうち、意味の変わらないものだけをそろえる。

/** 比べるときに無視する区切り（空白、中黒、ピリオド付きのイニシャルの間の空白など） */
const SEPARATORS = /[\s・･·.]/gu;

/**
 * 主体の名前の比較用のキー。NFKC（全角英数字を半角に）、英字を小文字に、空白と中黒を取り除く。
 * 「村上 春樹」「村上春樹」、「Haruki Murakami」「haruki murakami」は同じキーになる
 */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(SEPARATORS, "");
}

/** 括弧の種類（作品名の『』「」《》"" など）。題名の比較では取り除く */
const TITLE_BRACKETS = /[『』「」《》〈〉【】"“”'‘’]/gu;

/** 題名を囲む括弧を取り除く（Wikidata で検索する語にも使う）。『ノルウェイの森』 → ノルウェイの森 */
export function stripTitleBrackets(title: string): string {
  return title.replace(TITLE_BRACKETS, "").trim();
}

/** 作品の題名の比較用のキー。括弧を取り除いてから、名前のキーにする */
export function titleKey(title: string): string {
  return nameKey(stripTitleBrackets(title));
}
