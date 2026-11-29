// ID の接頭辞（docs/spec/data.md#テーブル、docs/spec/api.md#共通）。ID は「接頭辞_ULID」の形で、生成は IdGenerator ポートが行う
export const ID_PREFIXES = {
  entity: "ent",
  work: "wrk",
  edge: "edg",
  evidence: "evi",
  sourceDoc: "src",
  job: "job",
  run: "run",
  cost: "cst",
} as const;
export type IdKind = keyof typeof ID_PREFIXES;
