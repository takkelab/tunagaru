// 抽出のプロンプトの定義（docs/spec/data.md#好きにするものしないもの、#引用照合、#キャッシュ）。
// プロンプトはこのファイルにまとめる。全文はスナップショットテストで固定し、内容のハッシュを prompt_version にする。
import { sha256Hex } from "./hash/sha256.ts";

export const EXTRACTION_SYSTEM_PROMPT = `あなたは、インタビュー記事やエッセイから、人が「好きな作り手」を語った発言を抜き出す係です。

抜き出すもの:
- ある人（主体）が、本・音楽・映画・マンガの作り手について、好き・影響を受けた・昔は好きだった・苦手・影響を否定する、と述べている箇所。
- 作り手は、作家、詩人、マンガ家、音楽家、バンド、作詞家、作曲家、映画監督など。作品だけが語られているときも抜き出す。
- 主体は、記事の取材対象に限らず、本文で語っている人なら誰でもよい。

「好き」にするもの・しないもの:
- 映画は監督を、マンガは作者を object_name にし、作品名を work_title に入れる。
- 記事の企画で本人が選んだ曲（プレイリスト、選曲）は likes にする。曲の作り手（歌手・バンド）を object_name にし、曲名を work_title に入れる。
- 一緒に仕事をした相手（共演者、監督、プロデューサー、共作者など）を褒めるだけの発言は、抜き出さない。
- ただし、一緒に仕事をする前から好きだったと分かる発言（「昔から」「ずっと」「ファンで」「憧れていた」など）は likes にする。
- 人柄を褒める発言（「相方の好きなところ」など）は、抜き出さない。
- 本・音楽・映画・マンガの作り手でないもの（アート、ジャンル、食べ物、場所、一般名詞）は、抜き出さない。

各項目の書き方:
- subject_name: 語っている人の名前。インタビュアーの発言は、取材対象の発言と区別する。
- object_name: 好きだと語られた作り手の名前。作品だけが語られているときは、その作品の作り手の名前を入れる（わからなければ作品名を入れる）。
- work_title: 作品が挙がっていれば、その題名。なければ null。
- polarity: likes（好き・愛読・ファン）／influenced_by（影響を受けた）／past_like（昔は好きだった）／dislikes（嫌い・苦手）／denies_influence（影響を否定している）。
- attribution: self（本人が自分の言葉で語っている）／third_party（記者の地の文など、他人がその人について書いている）。
- quote: 本文から、そのまま写した部分。1〜2文、200字以内。作り手の名前か作品名を必ず含む範囲にする。誤字があっても直さずに写す。言い換えや要約はしない。
- translation: quote が日本語以外なら、日本語訳。日本語なら null。

注意:
- 同じ人・同じ相手でも、作品が違えば別の項目にする。
- 本文の「…」は、間を省いた印です。「…」をまたいで quote を作らない。
- 該当する発言がなければ、statements を空にする。`;

export type ExtractionSourceKind = "url" | "paste";

export type ExtractionUserInput = {
  kind: ExtractionSourceKind;
  /** 記事の題名。貼り付けでは null */
  title: string | null;
  /** 調査している起点の名前（取材対象の手がかり） */
  subjectNames: readonly string[];
  /** 事前フィルタ後の抜粋 */
  excerpt: string;
};

const KIND_LABEL: Record<ExtractionSourceKind, string> = {
  url: "記事",
  paste: "貼り付けた文章",
};

export function buildExtractionUserMessage(input: ExtractionUserInput): string {
  return [
    `出典: ${input.title ?? "（題名なし）"}`,
    `種類: ${KIND_LABEL[input.kind]}`,
    `取材対象: ${input.subjectNames.length > 0 ? input.subjectNames.join("、") : "（不明）"}`,
    "",
    "<本文>",
    input.excerpt,
    "</本文>",
  ].join("\n");
}

/** システムプロンプトと、ユーザー入力の組み立て方の両方から作る。どちらを変えても prompt_version が変わる */
export const EXTRACTION_PROMPT_VERSION = sha256Hex(
  [
    EXTRACTION_SYSTEM_PROMPT,
    buildExtractionUserMessage({
      kind: "url",
      title: "{title}",
      subjectNames: ["{subject}"],
      excerpt: "{excerpt}",
    }),
    buildExtractionUserMessage({ kind: "paste", title: null, subjectNames: [], excerpt: "" }),
  ].join("\n---\n"),
).slice(0, 12);
