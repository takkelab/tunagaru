// 作品と作り手の関係（work_creator.role）。docs/spec/data.md#作品
export const CREATOR_ROLES = ["author", "lyricist", "composer", "performer", "director"] as const;
export type CreatorRole = (typeof CREATOR_ROLES)[number];

/** 作り手ではないが、人物の作品一覧に含める関係（出演作）。重なりには数えない */
export type WorkRelation = CreatorRole | "cast";
