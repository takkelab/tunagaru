// pnpm cli extract --source <paste|url> <file or url> [--subject <名前>]... --dry-run
// 抽出器を単体で確かめる（docs/spec/api.md#cli）。いまは --dry-run だけ: LLMを呼ばずに、事前フィルタと見積もりを表示する。
// LLMを呼ぶ抽出は、予算の確認と cost_ledger への記録がある pnpm cli investigate で行う。
import type { PageFetchResult } from "../../app/ports/page-fetcher.ts";
import {
  type ExtractionSettings,
  type ExtractionSource,
  FULL_TEXT_MAX_TOKENS,
  planExtraction,
} from "../../app/usecases/extract.ts";

export type ExtractCommandDeps = {
  readText(path: string): string;
  fetchPage(url: string): Promise<PageFetchResult>;
  /** 1行ずつ出力する */
  out(line: string): void;
  settings: ExtractionSettings;
  jsonSchema: Record<string, unknown>;
  yenPerUsd: number;
};

export const EXTRACT_USAGE =
  "使い方: pnpm cli extract --source <paste|url> <file or url> [--subject <名前>]... --dry-run";

type ParsedArgs =
  | { ok: true; kind: "paste" | "url"; target: string; subjects: string[]; dryRun: boolean }
  | { ok: false; message: string };

export function parseExtractArgs(args: readonly string[]): ParsedArgs {
  let kind: string | undefined;
  let target: string | undefined;
  const subjects: string[] = [];
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--dry-run") dryRun = true;
    else if (a === "--source") kind = args[++i];
    else if (a === "--subject") {
      const name = args[++i];
      if (name === undefined) return { ok: false, message: "--subject に名前がありません" };
      subjects.push(name);
    } else if (a.startsWith("--")) return { ok: false, message: `不明なオプション: ${a}` };
    else if (target === undefined) target = a;
    else return { ok: false, message: `余分な引数: ${a}` };
  }
  if (kind !== "paste" && kind !== "url") {
    return { ok: false, message: "--source には paste か url を指定してください" };
  }
  if (target === undefined) return { ok: false, message: "ファイルか URL を指定してください" };
  return { ok: true, kind, target, subjects, dryRun };
}

/** 終了コードを返す */
export async function runExtractCommand(
  args: readonly string[],
  deps: ExtractCommandDeps,
): Promise<number> {
  const parsed = parseExtractArgs(args);
  if (!parsed.ok) {
    deps.out(parsed.message);
    deps.out(EXTRACT_USAGE);
    return 2;
  }
  if (!parsed.dryRun) {
    deps.out(
      "extract は見積もりだけです（--dry-run を付けてください）。LLMを呼んで保存するには pnpm cli investigate を使ってください。",
    );
    return 2;
  }

  const source = await loadSource(parsed.kind, parsed.target, deps);
  if (!source.ok) {
    deps.out(source.message);
    return 1;
  }
  const plan = planExtraction(source.source, parsed.subjects, deps.settings, {
    jsonSchema: deps.jsonSchema,
  });
  const { before, after } = plan.bodyTokens;
  const reduction = before === 0 ? 0 : Math.round((1 - after / before) * 100);
  const yen = plan.estimateUsd * deps.yenPerUsd;
  const lines = [
    "抽出の見積もり（--dry-run: LLMは呼びません）",
    `出典: ${parsed.kind} ${parsed.target}${source.source.title ? `（${source.source.title}）` : ""}`,
    `取材対象: ${parsed.subjects.length > 0 ? parsed.subjects.join("、") : "（指定なし）"}`,
    `モデル: ${plan.model}（prompt_version ${plan.promptVersion}）`,
  ];
  if (plan.prefilter.mode === "full") {
    lines.push(
      `送り方: 丸ごと（本文が${fmt(FULL_TEXT_MAX_TOKENS)}トークン以下のため）`,
      `段落: ${plan.prefilter.paragraphs.length}`,
      `本文のトークン数: ${fmt(before)}`,
    );
  } else {
    lines.push(
      `送り方: 事前フィルタ（本文が${fmt(FULL_TEXT_MAX_TOKENS)}トークンを超えるため）`,
      `段落: ${plan.prefilter.paragraphs.length} → ${plan.prefilter.kept.length}（事前フィルタ後）`,
      `本文のトークン数: ${fmt(before)} → ${fmt(after)}（事前フィルタで ${reduction}% 減）`,
    );
  }
  if (plan.request === null) {
    lines.push("該当する段落がないため、LLMを呼びません。見積もり: 0円");
  } else {
    lines.push(
      `送るトークン数: ${fmt(plan.promptTokens)}（システムプロンプトを含む）`,
      `出力の上限: ${fmt(plan.maxOutputTokens)} トークン`,
      `見積もり: ${yen.toFixed(2)}円（1ドル${deps.yenPerUsd}円。出力が上限まで出た場合）`,
    );
  }
  for (const line of lines) deps.out(line);
  return 0;
}

const fmt = (n: number): string => n.toLocaleString("en-US");

async function loadSource(
  kind: "paste" | "url",
  target: string,
  deps: ExtractCommandDeps,
): Promise<{ ok: true; source: ExtractionSource } | { ok: false; message: string }> {
  if (kind === "paste") {
    try {
      return { ok: true, source: { kind, title: null, body: deps.readText(target) } };
    } catch (e) {
      return { ok: false, message: `ファイルを読めませんでした: ${target}（${errorMessage(e)}）` };
    }
  }
  const result = await deps.fetchPage(target);
  if (!result.ok) {
    return { ok: false, message: `記事を取れませんでした: ${result.reason}: ${result.message}` };
  }
  return { ok: true, source: { kind, title: result.page.title, body: result.page.text } };
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));
