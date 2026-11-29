// PageFetcher ポートの実装（robots.txt の確認 → 取得 → 本文の抽出）
import type { FetchLike } from "../../app/ports/fetch.ts";
import type {
  PageFetcher,
  PageFetchFailure,
  PageFetchResult,
} from "../../app/ports/page-fetcher.ts";
import { decodeHtml, parseArticle } from "./html.ts";
import { isAllowedByRobots } from "./robots.ts";

export const USER_AGENT = "tunagaru/0.1 (personal, non-commercial)";
const PRODUCT_TOKEN = "tunagaru";
const HTML_TYPES = /^(text\/html|application\/xhtml\+xml)\b/i;

export class HttpPageFetcher implements PageFetcher {
  readonly #fetch: FetchLike;

  constructor(options: { fetchImpl: FetchLike }) {
    this.#fetch = options.fetchImpl;
  }

  async fetchPage(url: string): Promise<PageFetchResult> {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      return fail("http_error", `URL として読めません: ${url}`);
    }
    if (target.protocol !== "https:" && target.protocol !== "http:") {
      return fail("unsupported_content", `http(s) 以外のURLは取得しません: ${url}`);
    }
    const robots = await this.#robotsAllows(target);
    if (robots !== true) return { ok: false, ...robots };

    let res: Response;
    try {
      res = await this.#fetch(target.toString(), {
        headers: {
          "user-agent": USER_AGENT,
          "accept-language": "ja,en;q=0.8",
          accept: "text/html",
        },
      });
    } catch (e) {
      return fail("network", `取得できませんでした: ${url}（${errorMessage(e)}）`);
    }
    if (!res.ok)
      return fail("http_error", `取得に失敗しました（HTTP ${res.status}）: ${url}`, res.status);
    const contentType = res.headers.get("content-type");
    if (!contentType || !HTML_TYPES.test(contentType)) {
      return fail(
        "unsupported_content",
        `HTML ではありません（${contentType ?? "種類不明"}）: ${url}`,
        res.status,
      );
    }
    const html = decodeHtml(new Uint8Array(await res.arrayBuffer()), contentType);
    const { title, lang, paragraphs } = parseArticle(html);
    if (paragraphs.length === 0)
      return fail("empty", `本文が見つかりませんでした: ${url}`, res.status);
    return {
      ok: true,
      page: {
        url: res.url || target.toString(),
        title,
        lang,
        paragraphs,
        text: paragraphs.join("\n\n"),
      },
    };
  }

  /** robots.txt がない（4xx）なら許可、読めない（5xx・通信の失敗）なら RFC 9309 に従って禁止とみなす */
  async #robotsAllows(target: URL): Promise<true | PageFetchFailure> {
    const robotsUrl = `${target.origin}/robots.txt`;
    let res: Response;
    try {
      res = await this.#fetch(robotsUrl, { headers: { "user-agent": USER_AGENT } });
    } catch (e) {
      return failure(
        "robots_disallowed",
        `robots.txt を読めないため取得しません: ${robotsUrl}（${errorMessage(e)}）`,
      );
    }
    if (res.status >= 400 && res.status < 500) return true;
    if (!res.ok) {
      return failure(
        "robots_disallowed",
        `robots.txt を読めないため取得しません（HTTP ${res.status}）: ${robotsUrl}`,
        res.status,
      );
    }
    const path = `${target.pathname}${target.search}`;
    return isAllowedByRobots(await res.text(), PRODUCT_TOKEN, path)
      ? true
      : failure("robots_disallowed", `robots.txt で取得が禁止されています: ${target.toString()}`);
  }
}

function failure(
  reason: PageFetchFailure["reason"],
  message: string,
  status: number | null = null,
): PageFetchFailure {
  return { reason, message, status };
}

function fail(
  reason: PageFetchFailure["reason"],
  message: string,
  status: number | null = null,
): PageFetchResult {
  return { ok: false, ...failure(reason, message, status) };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
