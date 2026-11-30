// DB のポート（docs/spec/data.md#テーブル）。実装は src/adapters/db/。
// SQLite（better-sqlite3）は同期で動くので、ポートも同期にする。外部APIの呼び出しは transaction の外で済ませる。
import type { CreatorRole } from "../../domain/creator-role.ts";
import type { EdgeOrigin, EdgeStatus } from "../../domain/edge.ts";
import type { EntityKind } from "../../domain/entity.ts";
import type { CountedEdge, CountedStatus } from "../../domain/overlap.ts";
import type { QuoteMatch } from "../../domain/quote/locate.ts";
import type { FoundBy, SourceDocKind } from "../../domain/source-doc.ts";
import type { Attribution, Polarity } from "../../domain/statement.ts";
import type { CostRepo, ExtractionRunRepo, JobRepo } from "./jobs.ts";
import type { SettingRepo } from "./settings.ts";

export type EntityRecord = {
  id: string;
  kind: EntityKind;
  wikidataQid: string | null;
  displayName: string;
  description: string | null;
  /** 起点に追加した時刻（ISO 8601）。null なら起点ではない */
  seedAt: string | null;
  redirectTo: string | null;
  createdAt: string;
};

export type AliasInput = { name: string; lang: string };

export type WorkRecord = {
  id: string;
  title: string;
  wikidataQid: string | null;
  createdAt: string;
};

export type WorkCreatorInput = { entityId: string; role: CreatorRole };

export type SourceDocRecord = {
  id: string;
  kind: SourceDocKind;
  url: string | null;
  videoId: string | null;
  foundBy: FoundBy;
  title: string | null;
  lang: string;
  contentHash: string;
  textPath: string;
  timelinePath: string | null;
  fetchedAt: string;
};

export type EdgeRecord = {
  id: string;
  subjectId: string;
  /** 名寄せ待ち（pending_resolution）の間だけ null */
  objectId: string | null;
  polarity: Polarity;
  attribution: Attribution;
  status: EdgeStatus;
  origin: EdgeOrigin;
  createdAt: string;
  updatedAt: string;
};

export type EvidenceRecord = {
  id: string;
  edgeId: string;
  sourceDocId: string;
  spanStart: number;
  spanEnd: number;
  /** 本文側の文字列（最大200字） */
  quote: string;
  quoteHash: string;
  match: QuoteMatch;
  startSec: number | null;
  workId: string | null;
  /** LLM が返した作品名。作品が決まっても残す */
  workTitleRaw: string | null;
  translation: string | null;
  /** LLM が返した相手の名前。名寄せ待ちの確定と、別名の追加に使う */
  objectNameRaw: string;
};

export type RejectionKey = {
  subjectId: string;
  objectId: string;
  quoteHash: string;
  reason: string | null;
  createdAt: string;
};

/** 根拠を表示用に、出典と作品の情報と合わせたもの */
export type EvidenceView = {
  evidenceId: string;
  edgeId: string;
  quote: string;
  match: QuoteMatch;
  spanStart: number;
  spanEnd: number;
  startSec: number | null;
  attribution: Attribution;
  sourceDocId: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  workId: string | null;
  /** 作品が決まっていれば作品の題名、なければ LLM が返した作品名 */
  workTitle: string | null;
};

export type CountedEdgeFilter = {
  statuses: readonly CountedStatus[];
  polarities: readonly Polarity[];
};

export interface EntityRepo {
  getEntity(id: string): EntityRecord | null;
  findEntityByQid(qid: string): EntityRecord | null;
  /** 正規化した名前（domain の nameKey）が一致する別名を持つ主体の ID。統合済みは統合先にして重複を除く */
  findEntityIdsByAliasKey(key: string): string[];
  insertEntity(entity: EntityRecord, aliases: readonly AliasInput[]): void;
  /** すでにある別名（同じ名前と言語）は足さない */
  addAliases(entityId: string, aliases: readonly AliasInput[]): void;
  listAliases(entityId: string): AliasInput[];
  setSeedAt(entityId: string, seedAt: string | null): void;
  /** 起点（seed_at があり、統合されていない主体）。起点に追加した順 */
  listSeeds(): EntityRecord[];
}

export interface WorkRepo {
  getWork(id: string): WorkRecord | null;
  findWorkByQid(qid: string): WorkRecord | null;
  listWorksByCreator(entityId: string): WorkRecord[];
  insertWork(work: WorkRecord): void;
  /** すでにある組（作品・主体・役割）は足さない */
  addWorkCreators(workId: string, creators: readonly WorkCreatorInput[]): void;
  listWorkCreators(workId: string): WorkCreatorInput[];
  /** その作品を挙げた根拠 */
  listEvidenceByWork(workId: string): EvidenceRecord[];
  /** 「気になる」を付けた時刻。付いていなければ null */
  getWorkMark(workId: string): string | null;
  /** markedAt が null なら外す。すでに付いていれば、付けた時刻は変えない */
  setWorkMark(workId: string, markedAt: string | null): void;
  /** 「気になる」を付けた作品。付けた時刻の新しい順 */
  listMarkedWorks(): { workId: string; markedAt: string }[];
}

export interface SourceDocRepo {
  insertSourceDoc(doc: SourceDocRecord): void;
  getSourceDoc(id: string): SourceDocRecord | null;
  /** 同じURLの記録のうち、いちばん新しく取得したもの */
  findLatestSourceDocByUrl(url: string): SourceDocRecord | null;
  /** 同じ本文（content_hash）・同じURL（null なら URL なし）の記録 */
  findSourceDocByContent(contentHash: string, url: string | null): SourceDocRecord | null;
}

export interface EdgeRepo {
  getEdge(id: string): EdgeRecord | null;
  /** 確定した線（object が決まっているもの）を、主体・相手・極性・発言者で探す */
  findEdge(
    subjectId: string,
    objectId: string,
    polarity: Polarity,
    attribution: Attribution,
  ): EdgeRecord | null;
  /** 名寄せ待ちの線。subjectId を渡すと、その主体からの線だけ */
  listPendingEdges(subjectId?: string): EdgeRecord[];
  insertEdge(edge: EdgeRecord): void;
  updateEdge(
    id: string,
    patch: Partial<Pick<EdgeRecord, "objectId" | "status" | "updatedAt">>,
  ): void;
  deleteEdge(id: string): void;
  listEvidence(edgeId: string): EvidenceRecord[];
  getEvidence(id: string): EvidenceRecord | null;
  insertEvidence(evidence: EvidenceRecord): void;
  setEvidenceWork(evidenceId: string, workId: string): void;
  deleteEvidence(evidenceId: string): void;
  isRejected(subjectId: string, objectId: string, quoteHash: string): boolean;
  /** すでにあるキーは足さない */
  addRejectionKeys(keys: readonly RejectionKey[]): void;
}

export interface QueryRepo {
  /** 起点（seed_at があり、統合されていない主体）から、確定した相手への線のうち、条件に合うもの */
  listCountedEdges(filter: CountedEdgeFilter): CountedEdge[];
  listEvidenceViews(edgeIds: readonly string[]): EvidenceView[];
}

export interface Repo
  extends EntityRepo,
    WorkRepo,
    SourceDocRepo,
    EdgeRepo,
    QueryRepo,
    JobRepo,
    CostRepo,
    ExtractionRunRepo,
    SettingRepo {
  /** fn の中の書き込みを1つのトランザクションで行う。fn が例外を投げたら巻き戻す */
  transaction<T>(fn: () => T): T;
}
