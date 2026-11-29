import { describe, expect, it } from "vitest";
import { DB_MIGRATE_USAGE, runDbMigrateCommand } from "./db-migrate.ts";

function run(args: string[]) {
  const migrated: string[] = [];
  const lines: string[] = [];
  const code = runDbMigrateCommand(args, {
    defaultPath: "data/tunagaru.db",
    migrate: (path) => migrated.push(path),
    out: (line) => lines.push(line),
  });
  return { code, migrated, lines };
}

describe("db:migrate", () => {
  it.each([
    [[], "data/tunagaru.db"],
    [["--db", "tmp/x.db"], "tmp/x.db"],
  ])("%j → %s に当てる", (args, path) => {
    expect(run(args)).toEqual({
      code: 0,
      migrated: [path],
      lines: [`マイグレーションを当てました: ${path}`],
    });
  });

  it.each([[["--db"]], [["--other"]]])("%j は使い方を表示して終了コード2", (args) => {
    expect(run(args)).toEqual({ code: 2, migrated: [], lines: [DB_MIGRATE_USAGE] });
  });
});
