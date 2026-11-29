// drizzle-kit の設定。スキーマを変えたら `pnpm db:generate` でマイグレーションを作り、コミットする（docs/spec/data.md）
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/adapters/db/schema.ts",
  out: "./src/adapters/db/migrations",
});
