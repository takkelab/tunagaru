// 発言者が、調べている起点かどうかの判定（docs/spec/data.md#発言者の絞り込み）。
// LLM は記事の中の全員の発言を subject_name 付きで返す。対談の相手やインタビュアーの「好き」を起点の線にしないため、保存の前に絞る
import { nameKey } from "./name-key.ts";

/** 部分一致で認める名前の最短の長さ（正規化後）。「森野」は「森野しずく」に一致するが、1字では一致させない */
export const MIN_PARTIAL_NAME_LENGTH = 2;

/** 呼び方の末尾の敬称。「森野さん」は「森野」として比べる */
const HONORIFICS = /(さん|氏|くん|君|ちゃん|先生|様)$/u;

export function speakerKey(name: string): string {
  return nameKey(name).replace(HONORIFICS, "");
}

/**
 * subject_name が、起点の名前（表示名と別名）のどれかに当たるか。
 * 記事では名字だけで書かれることが多いので、どちらかがもう一方を含めば一致とみなす（短い方が2字以上のとき）
 */
export function isSpeakerOf(subjectName: string, names: readonly string[]): boolean {
  const speaker = speakerKey(subjectName);
  if (speaker === "") return false;
  return names.some((n) => {
    const name = speakerKey(n);
    if (name === "") return false;
    if (name === speaker) return true;
    const [short, long] = name.length <= speaker.length ? [name, speaker] : [speaker, name];
    return short.length >= MIN_PARTIAL_NAME_LENGTH && long.includes(short);
  });
}
