// pnpm db:migrate [--db <path>]
// DB ファイルを作り（なければ）、まだ当てていないマイグレーションを当てる。何度実行してもよい（docs/spec/process.md ステップ4）
export type DbMigrateDeps = {
  /** 既定の DB ファイル */
  defaultPath: string;
  migrate(path: string): void;
  out(line: string): void;
};

export const DB_MIGRATE_USAGE = "使い方: pnpm db:migrate [--db <path>]";

export function runDbMigrateCommand(args: readonly string[], deps: DbMigrateDeps): number {
  let path = deps.defaultPath;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    if (a === "--db" && next !== undefined) {
      path = next;
      i++;
    } else {
      deps.out(DB_MIGRATE_USAGE);
      return 2;
    }
  }
  deps.migrate(path);
  deps.out(`マイグレーションを当てました: ${path}`);
  return 0;
}
