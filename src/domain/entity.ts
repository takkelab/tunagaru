// 主体（人物・グループ）の種類（docs/spec/data.md#テーブル）
import { CREATOR_GROUP_CLASSES, type EntityFacts } from "./resolution.ts";

export const ENTITY_KINDS = ["person", "group"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** Wikidata の P31 から種類を決める。グループの種類に当たらなければ人物とする */
export function entityKindOf(facts: Pick<EntityFacts, "instanceOf">): EntityKind {
  return facts.instanceOf.some((c) => CREATOR_GROUP_CLASSES.has(c)) ? "group" : "person";
}
