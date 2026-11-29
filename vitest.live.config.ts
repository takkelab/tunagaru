import { defineConfig } from "vitest/config";

// pnpm test:live 用。実APIを少数だけ呼ぶ（docs/spec/testing.md#live-と評価）。fetch を止める setup は入れない
export default defineConfig({
  test: {
    include: ["test/live/**/*.live.test.ts"],
    testTimeout: 60_000,
    // 外部APIに負荷をかけないよう、1つずつ順に実行する
    fileParallelism: false,
  },
});
