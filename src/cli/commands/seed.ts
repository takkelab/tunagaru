// pnpm cli seed <name or QID>
// 人物を起点に追加する（docs/spec/api.md#cli）。候補が複数あれば、QID で選び直してもらう
import { addSeed } from "../../app/usecases/entities.ts";
import { lookupPerson, materializePerson } from "../../app/usecases/people.ts";
import type { ResolutionDeps } from "../../app/usecases/resolve-entity.ts";
import { errorMessage, unresolvedLines } from "./format.ts";

export type SeedCommandDeps = { resolution: ResolutionDeps; out(line: string): void };

export const SEED_USAGE = "使い方: pnpm cli seed <名前 か QID>";

export async function runSeedCommand(
  args: readonly string[],
  deps: SeedCommandDeps,
): Promise<number> {
  const query = args.join(" ").trim();
  if (query === "" || query.startsWith("--")) {
    deps.out(SEED_USAGE);
    return 2;
  }
  let found: Awaited<ReturnType<typeof lookupPerson>>;
  try {
    found = await lookupPerson(deps.resolution, query);
  } catch (e) {
    deps.out(`人物を探せませんでした（${errorMessage(e)}）`);
    return 1;
  }
  const unresolved = unresolvedLines(query, found);
  if (unresolved || found.kind === "ambiguous" || found.kind === "not_found") {
    for (const line of unresolved ?? []) deps.out(line);
    return 1;
  }
  const entity = materializePerson(deps.resolution, found);
  const qid = entity.wikidataQid ?? "QIDなし";
  if (entity.seedAt) {
    deps.out(`すでに起点です: ${entity.displayName}（${qid}）`);
    return 0;
  }
  addSeed(deps.resolution, entity.id);
  deps.out(`起点に追加しました: ${entity.displayName}（${qid}）`);
  return 0;
}
