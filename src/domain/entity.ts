// 主体（人物・グループ）の種類（docs/spec/data.md#テーブル）
import { CREATOR_GROUP_CLASSES, type EntityFacts } from "./resolution.ts";

export const ENTITY_KINDS = ["person", "group"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** Wikidata の P31 から種類を決める。グループの種類に当たらなければ人物とする */
export function entityKindOf(facts: Pick<EntityFacts, "instanceOf">): EntityKind {
  return facts.instanceOf.some((c) => CREATOR_GROUP_CLASSES.has(c)) ? "group" : "person";
}

/** Wikidata の「人間」（P31） */
export const HUMAN_CLASS = "Q5";

/** 起点の候補になりうるか（人物かグループ）。起点は作り手でなくてもよい（ADR 0026） */
export function isPersonOrGroup(facts: Pick<EntityFacts, "instanceOf">): boolean {
  return facts.instanceOf.some((c) => c === HUMAN_CLASS || CREATOR_GROUP_CLASSES.has(c));
}
