// SQLite を開き、マイグレーションを当てる（docs/spec/data.md）。DB を触ってよいのは src/adapters/db/ だけ（R6）
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** drizzle-kit が作ったマイグレーション（コミットする） */
export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "migrations");

/** 既定の DB ファイル（gitignore の data/ の下） */
export const DEFAULT_DB_PATH = join("data", "tunagaru.db");

/** DB を開く。":memory:" ならメモリ上に作る。外部キーの制約を有効にする */
export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const client = new Database(path);
  client.pragma("foreign_keys = ON");
  if (path !== ":memory:") client.pragma("journal_mode = WAL");
  return drizzle(client, { schema });
}

/** まだ当てていないマイグレーションだけを当てる。何度実行してもよい */
export function migrateDb(db: Db): void {
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
}

/** 開いてマイグレーションまで済ませる（テストと CLI 用） */
export function openMigratedDb(path: string): Db {
  const db = openDb(path);
  migrateDb(db);
  return db;
}
