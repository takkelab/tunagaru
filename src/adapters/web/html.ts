// HTML から本文の段落を取り出す。Readability で取れない記事（<div> の中を <br> で区切ったもの。試作Bで確認）は、
// ページ全体を <br> を段落の区切りとして読み直す予備の経路に回す。
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

const BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,dd,dt,figcaption,td,th";
const SKIP = "script,style,noscript,nav,header,footer,aside,form,template";
const INLINE = new Set(["SPAN", "A", "B", "STRONG", "EM", "I", "U", "SMALL", "RUBY", "MARK"]);
/** Readability の結果がこれより短ければ、予備の経路を使う */
export const MIN_READABLE_CHARS = 300;

export type ParsedHtml = { title: string | null; lang: string | null; paragraphs: string[] };

export function parseArticle(html: string): ParsedHtml {
  const { document } = parseHTML(html);
  const lang = document.documentElement?.getAttribute("lang") || null;
  const fallbackTitle = document.title?.trim() || null;
  const parsed = new Readability(document as unknown as Document).parse();
  let paragraphs = parsed?.content ? toParagraphs(parsed.content) : [];
  if (paragraphs.join("").length < MIN_READABLE_CHARS) {
    const whole = toParagraphs(html);
    if (whole.join("").length > paragraphs.join("").length) paragraphs = whole;
  }
  return { title: parsed?.title?.trim() || fallbackTitle, lang, paragraphs };
}

/** 末端のブロック要素と、文字を直接持つ <div> から段落を作る。<br> は段落の区切りにする */
export function toParagraphs(html: string): string[] {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyOf(html)}</body></html>`);
  const root = document.body;
  for (const el of root.querySelectorAll(SKIP)) el.remove();
  for (const br of root.querySelectorAll("br")) br.replaceWith("\n");
  const out: string[] = [];
  for (const el of root.querySelectorAll(`${BLOCKS},div`)) {
    const text =
      el.tagName === "DIV"
        ? [...el.childNodes]
            .filter((n) => n.nodeType === 3 || INLINE.has((n as Element).tagName))
            .map((n) => n.textContent ?? "")
            .join("")
        : el.querySelector(BLOCKS)
          ? ""
          : (el.textContent ?? "");
    for (const line of text.split(/\n+/)) {
      const t = line.replace(/\s+/g, " ").trim();
      if (t) out.push(t);
    }
  }
  return out;
}

function bodyOf(html: string): string {
  const m = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  return m?.[1] ?? html;
}

/** Content-Type か <meta charset> の文字コードで読む。わからなければ UTF-8 */
export function decodeHtml(bytes: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 4096));
  const charset =
    contentType?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    "utf-8";
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
