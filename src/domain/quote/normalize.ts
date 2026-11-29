// 照合用の正規化（docs/spec/data.md#引用照合 の「正規化」1〜5）。
// 正規化後の i 文字目が、元の本文のどの位置から来たかを map[i] に持つ（正規化前の位置に戻すため）。

/** 引用符。照合用の内部表現では、すべてこの1文字にそろえる */
const QUOTE_MARK = '"';
const QUOTES = new Set(['"', "“", "”", "„", "«", "»", "「", "」", "『", "』", "'", "‘", "’"]);
/** ダッシュ類。ただし長音記号「ー」は、カタカナの直後では変えない */
const DASH_MARK = "-";
const DASHES = new Set(["—", "–", "―", "ー", "-", "‐", "−"]);
const PROLONGED_SOUND = "ー";

export type Normalized = {
  text: string;
  /** map[i] は、正規化後の i 文字目（UTF-16 の単位）が来た、元の文字列の位置 */
  map: number[];
};

export type NormalizeOptions = {
  /** あいまい一致のときだけ true。カタカナをひらがなにそろえる（正規化の5） */
  fuzzy?: boolean;
};

/** 直前の文字と合わせて正規化する濁点・半濁点（半角の ﾞ ﾟ と、結合用の文字） */
const SOUND_MARKS = new Set([0xff9e, 0xff9f, 0x3099, 0x309a].map((c) => String.fromCharCode(c)));

const isKatakana = (c: string): boolean => c >= "ァ" && c <= "ヺ";
const isSpace = (c: string): boolean => /\s/u.test(c);

function katakanaToHiragana(c: string): string {
  return c >= "ァ" && c <= "ヶ" ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c;
}

/**
 * 正規化の単位（1文字と、後に続く濁点・半濁点）が終わる位置。
 * 「ﾊﾟ」のような半角カナは、濁点・半濁点と合わせないと NFKC で1文字にならないため
 */
export function unitEnd(source: string, start: number): number {
  let end = start + String.fromCodePoint(source.codePointAt(start) as number).length;
  while (SOUND_MARKS.has(source[end] ?? "")) end++;
  return end;
}

export function normalize(source: string, options: NormalizeOptions = {}): Normalized {
  const out: string[] = [];
  const map: number[] = [];
  // 先頭の空白を削るため、最初は「直前が空白」とみなす
  let prevSpace = true;
  let prevChar = "";
  const push = (c: string, at: number): void => {
    for (let k = 0; k < c.length; k++) {
      out.push(c[k] as string);
      map.push(at);
    }
  };

  for (let i = 0; i < source.length; ) {
    const raw = source.slice(i, unitEnd(source, i));
    for (const c of raw.normalize("NFKC")) {
      if (isSpace(c)) {
        if (!prevSpace) push(" ", i);
        prevSpace = true;
        continue;
      }
      prevSpace = false;
      let d = c;
      if (QUOTES.has(c)) d = QUOTE_MARK;
      else if (DASHES.has(c) && !(c === PROLONGED_SOUND && isKatakana(prevChar))) d = DASH_MARK;
      if (options.fuzzy) d = katakanaToHiragana(d);
      prevChar = c;
      push(d, i);
    }
    i += raw.length;
  }
  // 末尾の空白を削る
  if (out.at(-1) === " ") {
    out.pop();
    map.pop();
  }
  return { text: out.join(""), map };
}
