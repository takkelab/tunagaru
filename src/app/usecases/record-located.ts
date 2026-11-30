// 照合を通った発言を、起点の線として保存する（docs/spec/data.md#発言者の絞り込み）
import { isSpeakerOf } from "../../domain/speaker.ts";
import type { LocatedStatements } from "./extract.ts";
import { recordStatement } from "./record-statement.ts";
import type { ResolutionDeps } from "./resolve-entity.ts";

export type SourceOutcome = {
  label: string;
  /** cached: キャッシュを再利用した。extracted: LLMを呼んだ。skipped: 該当する段落がなく呼ばなかった */
  kind: "cached" | "extracted" | "skipped" | "failed";
  costUsd: number;
  recorded: number;
  pending: number;
  duplicates: number;
  dropped: number;
  /** 起点ではない人（対談の相手、インタビュアーなど）の発言で、保存しなかった数 */
  otherSpeakers: number;
  message: string | null;
};

/** 調べている起点と、発言者の判定に使う名前 */
export type Speaker = { id: string; speakerNames: string[] };

/**
 * 照合を通った発言のうち、起点自身の発言だけを保存する（docs/spec/data.md#発言者の絞り込み）。
 * キャッシュの出力には記事の全員の発言が入っているので、再利用のときも、ここで調べている起点に絞る
 */
export async function recordLocated(
  deps: ResolutionDeps,
  subject: Speaker,
  sourceDocId: string,
  lang: string,
  located: LocatedStatements,
  outcome: SourceOutcome,
): Promise<SourceOutcome> {
  const out = { ...outcome, dropped: located.dropped.length };
  for (const statement of located.located) {
    if (!isSpeakerOf(statement.subject_name, subject.speakerNames)) {
      out.otherSpeakers++;
      continue;
    }
    const r = await recordStatement(deps, { subjectId: subject.id, sourceDocId, statement, lang });
    if (r.kind === "skipped_self") continue;
    if (r.duplicate) out.duplicates++;
    else if (r.kind === "pending") out.pending++;
    else out.recorded++;
  }
  return out;
}
