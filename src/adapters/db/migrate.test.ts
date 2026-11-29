// 完了条件1: 空の DB にマイグレーションを2回当てても、どちらも成功する。
// あわせて、スキーマ（schema.ts）とマイグレーションのずれを検知する
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, describe, expect, it } from "vitest";
import { migrateDb, openDb } from "./open.ts";
import * as schema from "./schema.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "tunagaru-db-"));
  dirs.push(dir);
  return join(dir, "nested", "test.db");
}

const tables = Object.values(schema as Record<string, unknown>).filter((v): v is SQLiteTable =>
  is(v, SQLiteTable),
);

const APP_TABLES =
  "select name from sqlite_master where type = 'table' and name not like '%drizzle%' and name not like 'sqlite%'";

describe("migrateDb", () => {
  it("空の DB に2回当てても、どちらも成功する（ファイルを開き直しても）", () => {
    const path = tempDbPath();
    const first = openDb(path);
    expect(() => migrateDb(first)).not.toThrow();
    first.$client.close();
    const second = openDb(path);
    expect(() => migrateDb(second)).not.toThrow();
    expect(() => migrateDb(second)).not.toThrow();
    second.$client.close();
  });

  it("schema.ts のテーブルと列が、マイグレーション後の DB と一致する（db:generate のし忘れを検知する）", () => {
    const db = openDb(":memory:");
    migrateDb(db);
    const names = db.$client.prepare(APP_TABLES).all() as { name: string }[];
    const actual = Object.fromEntries(
      names.map(({ name }) => {
        const columns = db.$client.prepare(`pragma table_info(${name})`).all() as {
          name: string;
        }[];
        return [name, columns.map((c) => c.name).sort()];
      }),
    );
    const expected = Object.fromEntries(
      tables.map((t) => {
        const config = getTableConfig(t);
        return [config.name, config.columns.map((c) => c.name).sort()];
      }),
    );
    expect(actual).toEqual(expected);
  });

  it("外部キーの制約が有効になっている", () => {
    const db = openDb(":memory:");
    migrateDb(db);
    const insert = db.$client.prepare(
      "insert into alias (entity_id, name, name_key, lang) values ('ent_none', 'x', 'x', 'ja')",
    );
    expect(() => insert.run()).toThrow(/FOREIGN KEY/);
  });

  it("名寄せ待ちでない線は、相手が null にならない（CHECK 制約）", () => {
    const db = openDb(":memory:");
    migrateDb(db);
    db.$client
      .prepare(
        "insert into entity (id, kind, display_name, created_at) values ('ent_1', 'person', 'A', 't')",
      )
      .run();
    const insert = db.$client.prepare(
      "insert into edge (id, subject_id, object_id, polarity, attribution, status, origin, created_at, updated_at) values ('edg_1', 'ent_1', null, 'likes', 'self', 'unverified', 'llm', 't', 't')",
    );
    expect(() => insert.run()).toThrow(/CHECK/);
  });
});
