// Repo ポートの実装（SQLite）。テーブルごとの repo をまとめ、トランザクションを足す
import type { Repo } from "../../app/ports/repo.ts";
import type { Db } from "./open.ts";
import { edgeRepo } from "./repo-edges.ts";
import { entityRepo, sourceDocRepo, workRepo } from "./repo-entities.ts";
import { costRepo, extractionRunRepo, jobRepo } from "./repo-jobs.ts";
import { queryRepo } from "./repo-queries.ts";
import { viewRepo } from "./repo-views.ts";

export function sqliteRepo(db: Db): Repo {
  return {
    ...entityRepo(db),
    ...workRepo(db),
    ...sourceDocRepo(db),
    ...edgeRepo(db),
    ...queryRepo(db),
    ...jobRepo(db),
    ...costRepo(db),
    ...extractionRunRepo(db),
    ...viewRepo(db),
    // better-sqlite3 のトランザクションは入れ子にできる（内側は SAVEPOINT になる）
    transaction: (fn) => db.$client.transaction(fn)(),
  };
}

export { DEFAULT_DB_PATH, migrateDb, openDb, openMigratedDb } from "./open.ts";
export { FileTextStore } from "./text-store.ts";
