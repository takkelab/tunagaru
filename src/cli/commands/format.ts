// CLI の表示の部品（円の表示、人物の候補、引用の抜粋）
import type { PersonCandidate, PersonLookup } from "../../app/usecases/people.ts";

export const yen = (usd: number, yenPerUsd: number): string => `${(usd * yenPerUsd).toFixed(2)}円`;

export const fmt = (n: number): string => n.toLocaleString("en-US");

/** 引用の抜粋。長ければ max 字で切る */
export function snippet(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

export function candidateLines(candidates: readonly PersonCandidate[]): string[] {
  return candidates.map(
    (c) => `  ${c.qid ?? "（QIDなし）"}  ${c.label}${c.description ? ` — ${c.description}` : ""}`,
  );
}

/** 人物が1人に決まらなかったときの表示。決まったら null */
export function unresolvedLines(query: string, found: PersonLookup): string[] | null {
  if (found.kind === "not_found") return [`「${query}」に当たる人物が見つかりませんでした。`];
  if (found.kind === "ambiguous") {
    return [
      `「${query}」の候補が${found.candidates.length}件あります。QID で指定し直してください:`,
      ...candidateLines(found.candidates),
    ];
  }
  return null;
}

/** 決まった人物の表示（名前・QID・ローカルにあるか） */
export function personLine(found: Extract<PersonLookup, { kind: "local" | "wikidata" }>): string {
  if (found.kind === "local") {
    const e = found.entity;
    const state = e.seedAt ? "起点" : "登録済み・起点ではない";
    return `人物: ${e.displayName}（${e.wikidataQid ?? "QIDなし"}。${state}）`;
  }
  const e = found.entity;
  const desc = e.descriptions.ja ?? e.descriptions.en;
  return `人物: ${e.labels.ja ?? e.labels.en ?? e.qid}（${e.qid}${desc ? `。${desc}` : ""}。まだ登録していません）`;
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
