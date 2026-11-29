// pnpm cli extract --dry-run の出力をスナップショットで固定する（docs/spec/testing.md#スナップショット）。入力は架空の本文
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PageFetchResult } from "../../app/ports/page-fetcher.ts";
import { EXTRACTION_MAX_OUTPUT_TOKENS, YEN_PER_USD } from "../../shared/config/extraction.ts";
import { DEFAULT_MODEL, MODEL_PRICES } from "../../shared/config/models.ts";
import { extractionOutputJsonSchema } from "../../shared/contract/index.ts";
import { type ExtractCommandDeps, parseExtractArgs, runExtractCommand } from "./extract.ts";

const ARTICLE = "test/fixtures/texts/synthetic-article.txt";

function deps(overrides: Partial<ExtractCommandDeps> = {}) {
  const lines: string[] = [];
  const price = MODEL_PRICES[DEFAULT_MODEL];
  if (!price) throw new Error("単価がありません");
  const d: ExtractCommandDeps = {
    readText: (path) => readFileSync(path, "utf8"),
    fetchPage: async () => {
      throw new Error("fetchPage を呼ばない");
    },
    out: (line) => lines.push(line),
    settings: { model: DEFAULT_MODEL, maxOutputTokens: EXTRACTION_MAX_OUTPUT_TOKENS, price },
    jsonSchema: extractionOutputJsonSchema(),
    yenPerUsd: YEN_PER_USD,
    ...overrides,
  };
  return { d, lines };
}

describe("pnpm cli extract --dry-run", () => {
  it("貼り付けの本文から、送り方とトークン数と見積もり額（円）を表示する", async () => {
    const { d, lines } = deps();
    const code = await runExtractCommand(
      ["--source", "paste", ARTICLE, "--subject", "青井", "--dry-run"],
      d,
    );
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatchSnapshot();
  });

  it("2万トークンを超える本文で該当する段落がなければ、0円と表示する", async () => {
    const { d, lines } = deps({ readText: () => "今日は晴れです。\n".repeat(3000) });
    const code = await runExtractCommand(["--source", "paste", "none.txt", "--dry-run"], d);
    expect(code).toBe(0);
    expect(lines.join("\n")).toMatchSnapshot();
  });

  it("URL の記事を取り、題名を表示する", async () => {
    const page: PageFetchResult = {
      ok: true,
      page: {
        url: "https://example.com/a",
        title: "架空の記事",
        lang: "ja",
        paragraphs: ["川辺みどりの本が好きです。"],
        text: "川辺みどりの本が好きです。",
      },
    };
    const { d, lines } = deps({ fetchPage: async () => page });
    const code = await runExtractCommand(
      ["--source", "url", "https://example.com/a", "--dry-run"],
      d,
    );
    expect(code).toBe(0);
    expect(lines[1]).toBe("出典: url https://example.com/a（架空の記事）");
  });

  it.each([
    [
      "記事を取れない",
      { fetchPage: async () => ({ ok: false, reason: "http_error", message: "404", status: 404 }) },
      ["--source", "url", "https://example.com/x", "--dry-run"],
      "記事を取れませんでした: http_error: 404",
    ],
    [
      "ファイルを読めない",
      {
        readText: () => {
          throw new Error("ENOENT");
        },
      },
      ["--source", "paste", "missing.txt", "--dry-run"],
      "ファイルを読めませんでした: missing.txt（ENOENT）",
    ],
  ] as const)("%s場合は終了コード1", async (_, overrides, args, message) => {
    const { d, lines } = deps(overrides as Partial<ExtractCommandDeps>);
    expect(await runExtractCommand(args, d)).toBe(1);
    expect(lines).toEqual([message]);
  });

  it("--dry-run がなければ、LLMを呼ばずに終了コード2", async () => {
    const { d, lines } = deps();
    expect(await runExtractCommand(["--source", "paste", ARTICLE], d)).toBe(2);
    expect(lines).toHaveLength(1);
  });

  it("node で main.ts を実行しても同じ出力になる（pnpm cli の経路）", async () => {
    const args = ["--source", "paste", ARTICLE, "--subject", "青井", "--dry-run"];
    const res = spawnSync(process.execPath, ["src/cli/main.ts", "extract", ...args], {
      encoding: "utf8",
    });
    const { d, lines } = deps();
    await runExtractCommand(args, d);
    expect(res.status).toBe(0);
    expect(res.stdout.replace(/\r\n/g, "\n")).toBe(`${lines.join("\n")}\n`);
  });
});

describe("parseExtractArgs", () => {
  it.each([
    [["--source", "rss", "a"], "--source には paste か url を指定してください"],
    [["--source", "paste"], "ファイルか URL を指定してください"],
    [["--source", "paste", "a", "b"], "余分な引数: b"],
    [["--source", "paste", "a", "--verbose"], "不明なオプション: --verbose"],
    [["--source", "paste", "a", "--subject"], "--subject に名前がありません"],
  ])("%j → %s", (args, message) => {
    expect(parseExtractArgs(args)).toEqual({ ok: false, message });
  });
});
