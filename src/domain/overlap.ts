// 重なりと棚の数え方と並び順（docs/spec/data.md#重なり、ADR 0022・0026）。
// repo は「数える線」だけを返し、ここで作り手ごとにまとめて並べる。
import type { EdgeStatus } from "./edge.ts";
import {
  isShownPolarity,
  POLARITIES,
  type Polarity,
  type PolarityDisplayOptions,
} from "./statement.ts";

/** 数える線の状態。rejected と pending_resolution は数えない */
export const COUNTED_STATUSES = ["approved", "unverified"] as const satisfies readonly EdgeStatus[];
export type CountedStatus = (typeof COUNTED_STATUSES)[number];

/** 数える線の極性（likes・influenced_by。設定で past_like も） */
export function countedPolarities(options: PolarityDisplayOptions): Polarity[] {
  return POLARITIES.filter((p) => isShownPolarity(p, options));
}

/** 起点から作り手への、数える線1本 */
export type CountedEdge = {
  edgeId: string;
  seedId: string;
  seedName: string;
  creatorId: string;
  creatorName: string;
  status: CountedStatus;
  polarity: Polarity;
  evidenceCount: number;
};

export type SeedOnCreator = {
  seedId: string;
  seedName: string;
  /** その起点から作り手への線（極性ごとに別の線がありうる） */
  edgeIds: string[];
  /** その起点からの線のどれかが approved か */
  approved: boolean;
  evidenceCount: number;
};

export type OverlapSummary = {
  creatorId: string;
  creatorName: string;
  /** 重なりの数（線を持つ起点の人数） */
  seedCount: number;
  /** 確認の数（そのうち approved の線がある起点の人数） */
  approvedSeedCount: number;
  evidenceCount: number;
  /** 起点の名前の昇順 */
  seeds: SeedOnCreator[];
};

export type ShelfEntry = {
  creatorId: string;
  creatorName: string;
  edgeIds: string[];
  approved: boolean;
  evidenceCount: number;
  /** この作り手に線を持つ起点の人数（この起点を含む）。2以上なら重なり */
  overlapSeedCount: number;
  /** この起点以外で、同じ作り手に線を持つ起点（名前の昇順） */
  otherSeeds: { seedId: string; seedName: string }[];
};

/** 表示名の比較。環境の照合順序に左右されないように、コード単位で比べる */
export function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function groupByCreator(edges: readonly CountedEdge[]): Map<string, OverlapSummary> {
  const byCreator = new Map<string, OverlapSummary>();
  for (const e of edges) {
    let summary = byCreator.get(e.creatorId);
    if (!summary) {
      summary = {
        creatorId: e.creatorId,
        creatorName: e.creatorName,
        seedCount: 0,
        approvedSeedCount: 0,
        evidenceCount: 0,
        seeds: [],
      };
      byCreator.set(e.creatorId, summary);
    }
    let seed = summary.seeds.find((s) => s.seedId === e.seedId);
    if (!seed) {
      seed = {
        seedId: e.seedId,
        seedName: e.seedName,
        edgeIds: [],
        approved: false,
        evidenceCount: 0,
      };
      summary.seeds.push(seed);
    }
    seed.edgeIds.push(e.edgeId);
    seed.approved ||= e.status === "approved";
    seed.evidenceCount += e.evidenceCount;
  }
  for (const s of byCreator.values()) {
    s.seeds.sort(
      (a, b) => compareNames(a.seedName, b.seedName) || compareNames(a.seedId, b.seedId),
    );
    for (const seed of s.seeds) seed.edgeIds.sort(compareNames);
    s.seedCount = s.seeds.length;
    s.approvedSeedCount = s.seeds.filter((x) => x.approved).length;
    s.evidenceCount = s.seeds.reduce((n, x) => n + x.evidenceCount, 0);
  }
  return byCreator;
}

/** 重なりの並び順: 重なりの数 → 確認の数 → 根拠の数（いずれも降順）→ 表示名の昇順 */
export function compareOverlaps(a: OverlapSummary, b: OverlapSummary): number {
  return (
    b.seedCount - a.seedCount ||
    b.approvedSeedCount - a.approvedSeedCount ||
    b.evidenceCount - a.evidenceCount ||
    compareNames(a.creatorName, b.creatorName) ||
    compareNames(a.creatorId, b.creatorId)
  );
}

/** 2人以上の起点が線を持つ作り手を、重なりの並び順で返す */
export function summarizeOverlaps(edges: readonly CountedEdge[]): OverlapSummary[] {
  return [...groupByCreator(edges).values()].filter((s) => s.seedCount >= 2).sort(compareOverlaps);
}

/** 棚の並び順: approved を先に → 根拠の数の降順 → 表示名の昇順 */
export function compareShelfEntries(a: ShelfEntry, b: ShelfEntry): number {
  return (
    Number(b.approved) - Number(a.approved) ||
    b.evidenceCount - a.evidenceCount ||
    compareNames(a.creatorName, b.creatorName) ||
    compareNames(a.creatorId, b.creatorId)
  );
}

/** 起点1人の棚。edges には全起点の数える線を渡す（重なりの人数を出すため） */
export function buildShelf(seedId: string, edges: readonly CountedEdge[]): ShelfEntry[] {
  const entries: ShelfEntry[] = [];
  for (const s of groupByCreator(edges).values()) {
    const mine = s.seeds.find((x) => x.seedId === seedId);
    if (!mine) continue;
    entries.push({
      creatorId: s.creatorId,
      creatorName: s.creatorName,
      edgeIds: mine.edgeIds,
      approved: mine.approved,
      evidenceCount: mine.evidenceCount,
      overlapSeedCount: s.seedCount,
      otherSeeds: s.seeds
        .filter((x) => x.seedId !== seedId)
        .map((x) => ({ seedId: x.seedId, seedName: x.seedName })),
    });
  }
  return entries.sort(compareShelfEntries);
}
