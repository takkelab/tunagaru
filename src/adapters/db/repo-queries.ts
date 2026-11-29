// 重なりと棚のための読み出し（QueryRepo の実装）。数え方と並び順は domain の overlap.ts
import { and, count, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { alias as aliasedTable } from "drizzle-orm/sqlite-core";
import type { EvidenceView, QueryRepo } from "../../app/ports/repo.ts";
import type { Db } from "./open.ts";
import { edge, entity, evidence, sourceDoc, work } from "./schema.ts";

export function queryRepo(db: Db): QueryRepo {
  return {
    listCountedEdges(filter) {
      if (filter.statuses.length === 0 || filter.polarities.length === 0) return [];
      const seed = aliasedTable(entity, "seed");
      const creator = aliasedTable(entity, "creator");
      return db
        .select({
          edgeId: edge.id,
          seedId: seed.id,
          seedName: seed.displayName,
          creatorId: creator.id,
          creatorName: creator.displayName,
          status: edge.status,
          polarity: edge.polarity,
          evidenceCount: count(evidence.id),
        })
        .from(edge)
        .innerJoin(seed, eq(seed.id, edge.subjectId))
        .innerJoin(creator, eq(creator.id, edge.objectId))
        .leftJoin(evidence, eq(evidence.edgeId, edge.id))
        .where(
          and(
            isNotNull(seed.seedAt),
            isNull(seed.redirectTo),
            isNull(creator.redirectTo),
            inArray(edge.status, [...filter.statuses]),
            inArray(edge.polarity, [...filter.polarities]),
          ),
        )
        .groupBy(edge.id)
        .orderBy(edge.id)
        .all()
        .map((r) => {
          // inArray で絞っているので、ここに来るのは数える状態だけ
          const status = r.status === "approved" ? "approved" : "unverified";
          return { ...r, status };
        });
    },
    listEvidenceViews(edgeIds): EvidenceView[] {
      if (edgeIds.length === 0) return [];
      return db
        .select({
          evidenceId: evidence.id,
          edgeId: evidence.edgeId,
          quote: evidence.quote,
          match: evidence.match,
          spanStart: evidence.spanStart,
          spanEnd: evidence.spanEnd,
          startSec: evidence.startSec,
          attribution: edge.attribution,
          sourceDocId: evidence.sourceDocId,
          sourceUrl: sourceDoc.url,
          sourceTitle: sourceDoc.title,
          workId: evidence.workId,
          workTitle: work.title,
          workTitleRaw: evidence.workTitleRaw,
        })
        .from(evidence)
        .innerJoin(edge, eq(edge.id, evidence.edgeId))
        .innerJoin(sourceDoc, eq(sourceDoc.id, evidence.sourceDocId))
        .leftJoin(work, eq(work.id, evidence.workId))
        .where(inArray(evidence.edgeId, [...edgeIds]))
        .orderBy(evidence.edgeId, evidence.id)
        .all()
        .map(({ workTitleRaw, ...r }) => ({ ...r, workTitle: r.workTitle ?? workTitleRaw }));
    },
  };
}
