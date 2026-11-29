// 名寄せの判定（docs/spec/data.md#名寄せ、ADR 0005・0023）。
// 候補の取得（ローカルDB・Wikidata）は app が行い、ここでは「どの候補が残るか」「1件に決まったか」だけを決める。
import type { CreatorRole } from "./creator-role.ts";

/** Wikidata の候補のうち、判定に使う部分（app/ports の WikidataEntity と同じ形） */
export type EntityFacts = {
  qid: string;
  /** P31（何であるか） */
  instanceOf: readonly string[];
  /** P106（職業） */
  occupations: readonly string[];
};

export type WorkFacts = {
  qid: string;
  instanceOf: readonly string[];
  creators: readonly { role: CreatorRole; qid: string }[];
};

/**
 * 「好き」の相手になりうる職業（本・音楽・映画・マンガの作り手。ADR 0026）。
 * 下位の職業（推理作家など）は Wikidata では別のQIDなので、よく使われるものを並べる
 */
export const CREATOR_OCCUPATIONS: ReadonlySet<string> = new Set([
  // 本
  "Q36180", // 著作家
  "Q482980", // 作家
  "Q6625963", // 小説家
  "Q49757", // 詩人
  "Q11774202", // 随筆家
  "Q4853732", // 児童文学作家
  "Q18844224", // SF作家
  "Q15949613", // 短編作家
  "Q12144794", // 散文作家
  "Q214917", // 劇作家
  "Q28389", // 脚本家
  "Q1930187", // ジャーナリスト
  "Q333634", // 翻訳家
  // 音楽
  "Q639669", // 音楽家
  "Q177220", // 歌手
  "Q488205", // シンガーソングライター
  "Q36834", // 作曲家
  "Q822146", // 作詞家
  "Q753110", // ソングライター
  "Q183945", // 音楽プロデューサー
  "Q2252262", // ラッパー
  "Q855091", // ギタリスト
  "Q486748", // ピアニスト
  "Q386854", // ドラマー
  "Q584301", // ベーシスト
  "Q130857", // DJ
  // 映画
  "Q2526255", // 映画監督
  "Q3455803", // 監督
  // マンガ
  "Q191633", // 日本の漫画家
  "Q715301", // 漫画家（comics artist）
  "Q1114448", // コミックアーティスト（cartoonist）
  "Q644687", // イラストレーター
]);

/** グループ（バンドなど）の P31。グループは職業を持たないので、P31 で作り手とみなす */
export const CREATOR_GROUP_CLASSES: ReadonlySet<string> = new Set([
  "Q215380", // 音楽グループ
  "Q5741069", // ロックバンド
  "Q2088357", // 音楽アンサンブル
  "Q9212979", // 音楽デュオ
  "Q641066", // ガール・グループ
  "Q216337", // ボーイ・バンド
  "Q19464263", // ラップ・グループ
]);

/** 映画の P31。映画の作り手は監督（P57）だけとみなす（ADR 0026） */
export const FILM_CLASSES: ReadonlySet<string> = new Set([
  "Q11424", // 映画
  "Q202866", // アニメーション映画
  "Q24862", // 短編映画
  "Q93204", // ドキュメンタリー映画
  "Q506240", // テレビ映画
  "Q24869", // 長編映画
]);

/** 本・音楽・映画・マンガの作り手らしいか（職業かグループの種類で判定する） */
export function isCreatorLike(facts: EntityFacts): boolean {
  return (
    facts.occupations.some((o) => CREATOR_OCCUPATIONS.has(o)) ||
    facts.instanceOf.some((c) => CREATOR_GROUP_CLASSES.has(c))
  );
}

export type Decision<T> =
  | { kind: "decided"; value: T }
  /** 候補が0件か、2件以上で決まらない。候補は S7 で本人が選ぶ */
  | { kind: "undecided"; candidates: T[] };

/** 重複を除いて、1件だけなら決まり */
export function decideOne<T>(candidates: readonly T[], key: (c: T) => string): Decision<T> {
  const seen = new Map<string, T>();
  for (const c of candidates) if (!seen.has(key(c))) seen.set(key(c), c);
  const unique = [...seen.values()];
  const [only] = unique;
  return unique.length === 1 && only !== undefined
    ? { kind: "decided", value: only }
    : { kind: "undecided", candidates: unique };
}

/** 主体の候補（Wikidata）から、作り手らしいものに絞って決める */
export function decideEntityCandidate<T extends EntityFacts>(
  candidates: readonly T[],
): Decision<T> {
  const creators = candidates.filter(isCreatorLike);
  const decision = decideOne(creators, (c) => c.qid);
  // 作り手らしい候補がなければ、S7 で選べるように元の候補を残す
  if (creators.length === 0) return { kind: "undecided", candidates: dedupe(candidates) };
  return decision;
}

function dedupe<T extends { qid: string }>(candidates: readonly T[]): T[] {
  return [...new Map(candidates.map((c) => [c.qid, c])).values()];
}

/** 作品の候補で、その主体が作り手として認められる役割。映画は監督だけ */
export function creatorRolesFor(work: WorkFacts, creatorQid: string): CreatorRole[] {
  const film = work.instanceOf.some((c) => FILM_CLASSES.has(c));
  return work.creators
    .filter((c) => c.qid === creatorQid && (!film || c.role === "director"))
    .map((c) => c.role);
}

/** 作品の候補（Wikidata）から、その主体が作り手であるものに絞って決める。題名だけでは決めない */
export function decideWorkCandidate<T extends WorkFacts>(
  candidates: readonly T[],
  creatorQid: string,
): Decision<T> {
  return decideOne(
    candidates.filter((w) => creatorRolesFor(w, creatorQid).length > 0),
    (w) => w.qid,
  );
}
