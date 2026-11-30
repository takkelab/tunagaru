// 名寄せ待ちの一覧と確定（docs/spec/api.md の GET /api/queues/resolution・POST /api/edges/:id/resolve、
// docs/spec/screens.md#s7-名寄せ待ちの一覧）。候補は保存していないので、一覧を開くたびに Wikidata を引き直す
import type { EntityKind } from "../../domain/entity.ts";
import { type Page, paginate } from "../../domain/page.ts";
import { decideEntityCandidate } from "../../domain/resolution.ts";
import type { Attribution, Polarity } from "../../domain/statement.ts";
import { AppError, conflict, notFound } from "../errors.ts";
import { createLocalEntity, requireEntity } from "./entities.ts";
import { resolvePendingEdge } from "./pending.ts";
import {
  MAX_PENDING_CANDIDATES,
  type ResolutionDeps,
  searchWikidataEntities,
} from "./resolve-entity.ts";
import type { Candidate } from "./search.ts";
import { type EntitySummary, summaryOf } from "./views.ts";

export type PendingItem = {
  edge: { id: string; subject: EntitySummary; polarity: Polarity; attribution: Attribution };
  /** LLM が返した相手の名前 */
  rawName: string;
  /** 最初の根拠の引用（どの話の相手かを見分けるため） */
  quote: string;
  candidates: Candidate[];
  /** Wikidata に接続できなかったときの理由。そのときの候補は空 */
  candidatesError: string | null;
};

async function candidatesFor(
  deps: ResolutionDeps,
  rawName: string,
): Promise<Pick<PendingItem, "candidates" | "candidatesError">> {
  try {
    const found = await searchWikidataEntities(deps.wikidata, rawName);
    const decision = decideEntityCandidate(found);
    const list = decision.kind === "decided" ? [decision.value] : decision.candidates;
    return {
      candidates: list.slice(0, MAX_PENDING_CANDIDATES).map((e) => ({
        qid: e.qid,
        label: e.labels.ja ?? e.labels.en ?? e.qid,
        description: e.descriptions.ja ?? e.descriptions.en,
      })),
      candidatesError: null,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    return { candidates: [], candidatesError: `Wikidataに接続できません（${detail}）` };
  }
}

export async function resolutionQueue(
  deps: ResolutionDeps,
  offset: number,
  limit: number,
): Promise<Page<PendingItem>> {
  const page = paginate(deps.repo.listPendingEdges(), offset, limit);
  const items: PendingItem[] = [];
  for (const edge of page.items) {
    const [first] = deps.repo.listEvidence(edge.id);
    const rawName = first?.objectNameRaw ?? "";
    items.push({
      edge: {
        id: edge.id,
        subject: summaryOf(deps.repo, edge.subjectId),
        polarity: edge.polarity,
        attribution: edge.attribution,
      },
      rawName,
      quote: first?.quote ?? "",
      ...(await candidatesFor(deps, rawName)),
    });
  }
  return { items, nextCursor: page.nextCursor };
}

export type ResolveInput =
  | { entityId: string; addAlias?: boolean | undefined }
  | { createLocal: { displayName: string; kind: EntityKind } }
  | { discard: true };

export type ResolveOutcome = { kind: "resolved"; edgeId: string } | { kind: "discarded" };

const SELF = "相手に、話している本人自身は選べません";

/** 名寄せ待ちの線の相手を確定する（S7）。選んだ主体に、LLM が返した名前を別名として足せる */
export async function resolveQueued(
  deps: ResolutionDeps,
  edgeId: string,
  input: ResolveInput,
): Promise<ResolveOutcome> {
  const edge = deps.repo.getEdge(edgeId);
  if (!edge) throw notFound(`線 ${edgeId} がありません`);
  if (edge.status !== "pending_resolution") {
    throw conflict(`線 ${edgeId} は名寄せ待ちではありません`);
  }
  const evidence = deps.repo.listEvidence(edgeId);
  if ("discard" in input) {
    deps.repo.transaction(() => {
      for (const ev of evidence) deps.repo.deleteEvidence(ev.id);
      deps.repo.deleteEdge(edgeId);
    });
    return { kind: "discarded" };
  }

  let entityId: string;
  if ("createLocal" in input) {
    const displayName = input.createLocal.displayName.trim();
    if (displayName === "") throw new AppError("validation", "名前を入れてください");
    entityId = createLocalEntity(deps, {
      displayName,
      kind: input.createLocal.kind,
      lang: "ja",
    }).id;
  } else {
    entityId = requireEntity(deps.repo, input.entityId).id;
    if (edge.subjectId === entityId) throw conflict(SELF);
    if (input.addAlias) {
      const names = [...new Set(evidence.map((e) => e.objectNameRaw).filter((n) => n !== ""))];
      deps.repo.transaction(() =>
        deps.repo.addAliases(
          entityId,
          names.map((name) => ({ name, lang: "ja" })),
        ),
      );
    }
  }
  const result = await resolvePendingEdge(deps, edgeId, entityId);
  if (result.kind === "skipped_self") throw conflict(SELF);
  return { kind: "resolved", edgeId: result.edgeId };
}
