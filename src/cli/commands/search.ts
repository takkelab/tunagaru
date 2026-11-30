// pnpm cli search <q>
// 主体を検索する（docs/spec/api.md#cli）。ローカルの主体を先に、Wikidata の人物・グループを後に出す
import type { ResolutionDeps } from "../../app/usecases/resolve-entity.ts";
import { searchEntities } from "../../app/usecases/search.ts";
import { candidateLines, errorMessage } from "./format.ts";

export type SearchCommandDeps = { resolution: ResolutionDeps; out(line: string): void };

export async function runSearchCommand(
  args: readonly string[],
  deps: SearchCommandDeps,
): Promise<number> {
  const query = args.join(" ").trim();
  if (query === "" || query.startsWith("--")) {
    deps.out("使い方: pnpm cli search <名前 か QID>");
    return 2;
  }
  let result: Awaited<ReturnType<typeof searchEntities>>;
  try {
    result = await searchEntities(deps.resolution, query);
  } catch (e) {
    deps.out(`検索できませんでした（${errorMessage(e)}）`);
    return 1;
  }
  deps.out(`ローカル: ${result.local.length}件`);
  for (const e of result.local) {
    const state = e.isSeed ? "起点" : "起点ではない";
    deps.out(`  ${e.wikidataQid ?? "（QIDなし）"}  ${e.displayName}（${state}）`);
  }
  deps.out(`Wikidata: ${result.wikidata.length}件`);
  for (const line of candidateLines(result.wikidata)) deps.out(line);
  return 0;
}
