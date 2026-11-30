// pnpm cli overlaps [--past-like]
// 重なりの一覧を表示する（docs/spec/data.md#重なり）。根拠は引用の抜粋と元の記事のURL
import type { QueryRepo } from "../../app/ports/repo.ts";
import { listOverlaps } from "../../app/usecases/overlaps.ts";
import { snippet } from "./format.ts";

export type OverlapsCommandDeps = { repo: QueryRepo; out(line: string): void };

export function runOverlapsCommand(args: readonly string[], deps: OverlapsCommandDeps): number {
  const unknown = args.filter((a) => a !== "--past-like");
  if (unknown.length > 0) {
    deps.out("使い方: pnpm cli overlaps [--past-like]");
    return 2;
  }
  const overlaps = listOverlaps(deps.repo, { includePastLike: args.includes("--past-like") });
  deps.out(`重なり（2人以上の起点が好きと言っている作り手）: ${overlaps.length}件`);
  overlaps.forEach((o, i) => {
    deps.out(
      `${i + 1}. ${o.creatorName} — ${o.seedCount}人（確認 ${o.approvedSeedCount}/${o.seedCount}）・根拠 ${o.evidenceCount}`,
    );
    for (const seed of o.seeds) {
      for (const ev of seed.evidence) {
        const work = ev.workTitle ? `『${ev.workTitle}』 ` : "";
        const where = ev.sourceUrl ?? ev.sourceTitle ?? "貼り付けた本文";
        deps.out(`   ${seed.seedName}: ${work}「${snippet(ev.quote)}」 ${where}`);
      }
    }
  });
  return 0;
}
