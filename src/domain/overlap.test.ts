import { describe, expect, it } from "vitest";
import {
  buildShelf,
  type CountedEdge,
  compareOverlaps,
  compareShelfEntries,
  countedPolarities,
  type OverlapSummary,
  type ShelfEntry,
  summarizeOverlaps,
} from "./overlap.ts";

const edge = (
  edgeId: string,
  seed: string,
  creator: string,
  status: CountedEdge["status"] = "unverified",
  evidenceCount = 1,
): CountedEdge => ({
  edgeId,
  seedId: `ent_${seed}`,
  seedName: seed,
  creatorId: `ent_${creator}`,
  creatorName: creator,
  status,
  polarity: "likes",
  evidenceCount,
});

const summary = (
  creatorName: string,
  seedCount: number,
  approvedSeedCount: number,
  evidenceCount: number,
): OverlapSummary => ({
  creatorId: `ent_${creatorName}`,
  creatorName,
  seedCount,
  approvedSeedCount,
  evidenceCount,
  seeds: [],
});

describe("countedPolarities", () => {
  it.each([
    [false, ["likes", "influenced_by"]],
    [true, ["likes", "influenced_by", "past_like"]],
  ])("past_like を含めるか=%s", (includePastLike, expected) => {
    expect(countedPolarities({ includePastLike })).toEqual(expected);
  });
});

describe("compareOverlaps（重なりの並び順）", () => {
  it.each<[string, OverlapSummary, OverlapSummary]>([
    ["重なりの数が多い方が先", summary("ん", 3, 0, 1), summary("あ", 2, 2, 9)],
    ["同数なら確認の数が多い方が先", summary("ん", 2, 1, 1), summary("あ", 2, 0, 9)],
    ["それも同じなら根拠の数が多い方が先", summary("ん", 2, 1, 5), summary("あ", 2, 1, 2)],
    ["すべて同じなら表示名の昇順", summary("あ", 2, 1, 2), summary("ん", 2, 1, 2)],
  ])("%s", (_, first, second) => {
    expect([second, first].sort(compareOverlaps)).toEqual([first, second]);
  });
});

const shelfEntry = (creatorName: string, approved: boolean, evidenceCount: number): ShelfEntry => ({
  creatorId: `ent_${creatorName}`,
  creatorName,
  edgeIds: [],
  approved,
  evidenceCount,
  overlapSeedCount: 1,
  otherSeeds: [],
});

describe("compareShelfEntries（棚の並び順）", () => {
  it.each<[string, ShelfEntry, ShelfEntry]>([
    ["approved が先", shelfEntry("ん", true, 1), shelfEntry("あ", false, 9)],
    ["同じなら根拠の数の降順", shelfEntry("ん", false, 3), shelfEntry("あ", false, 1)],
    ["それも同じなら表示名の昇順", shelfEntry("あ", false, 1), shelfEntry("ん", false, 1)],
  ])("%s", (_, first, second) => {
    expect([second, first].sort(compareShelfEntries)).toEqual([first, second]);
  });
});

describe("summarizeOverlaps", () => {
  it("2人以上の起点が線を持つ作り手だけを、起点ごとにまとめて返す", () => {
    const edges = [
      edge("e1", "A", "X", "approved", 2),
      edge("e2", "B", "X"),
      { ...edge("e3", "B", "X"), polarity: "influenced_by" as const },
      edge("e4", "A", "Y"),
    ];
    expect(summarizeOverlaps(edges)).toEqual([
      {
        creatorId: "ent_X",
        creatorName: "X",
        seedCount: 2,
        approvedSeedCount: 1,
        evidenceCount: 4,
        seeds: [
          { seedId: "ent_A", seedName: "A", edgeIds: ["e1"], approved: true, evidenceCount: 2 },
          {
            seedId: "ent_B",
            seedName: "B",
            edgeIds: ["e2", "e3"],
            approved: false,
            evidenceCount: 2,
          },
        ],
      },
    ]);
  });
});

describe("buildShelf", () => {
  it("その起点の作り手を棚の並び順で返し、重なりの人数とほかの起点を添える", () => {
    const edges = [
      edge("e1", "A", "X"),
      edge("e2", "B", "X"),
      edge("e3", "A", "Y", "approved"),
      edge("e4", "B", "Z"),
    ];
    expect(buildShelf("ent_A", edges)).toEqual([
      {
        creatorId: "ent_Y",
        creatorName: "Y",
        edgeIds: ["e3"],
        approved: true,
        evidenceCount: 1,
        overlapSeedCount: 1,
        otherSeeds: [],
      },
      {
        creatorId: "ent_X",
        creatorName: "X",
        edgeIds: ["e1"],
        approved: false,
        evidenceCount: 1,
        overlapSeedCount: 2,
        otherSeeds: [{ seedId: "ent_B", seedName: "B" }],
      },
    ]);
  });
});
