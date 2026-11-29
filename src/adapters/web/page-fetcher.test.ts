// URL取得アダプタのテスト。本文は自分で書いた架空のHTML（test/fixtures/web/）だけを使う（ADR 0019）
import { describe, expect, it } from "vitest";
import {
  createReplayFetch,
  readFixture,
  syntheticCassette,
} from "../../../tools/cassette/cassette.ts";
import { HttpPageFetcher } from "./page-fetcher.ts";

const HTML = { "content-type": "text/html; charset=utf-8" };
const ROBOTS_OK = {
  url: "https://news.example/robots.txt",
  body: "User-agent: *\nDisallow: /private/\n",
};

function fetcherFor(entries: Parameters<typeof syntheticCassette>[0]) {
  return new HttpPageFetcher({ fetchImpl: createReplayFetch(syntheticCassette(entries)) });
}

describe("HttpPageFetcher", () => {
  it("Readability で記事の本文とタイトルを段落に分けて取る（ナビ・関連記事・フッターは含めない）", async () => {
    const fetcher = fetcherFor([
      ROBOTS_OK,
      {
        url: "https://news.example/culture/morino",
        headers: HTML,
        body: readFixture("web/article.html"),
      },
    ]);
    const result = await fetcher.fetchPage("https://news.example/culture/morino");
    const paragraphs = [
      "小説家・森野しずくに聞く、書くことと読むこと",
      "この記事は、テストのために書いた架空のインタビューです。登場する人物と発言は、すべて架空のものです。",
      "――森野さんが小説を書き始めたきっかけを教えてください。",
      "森野：高校生のころ、図書室で川辺みどりさんの『夜の温室』を読んだのが始まりです。読み終えたあと、しばらく席を立てませんでした。いまでも年に一度は読み返していて、いちばん好きな小説を聞かれたら、迷わずこの本を挙げます。",
      "――音楽からの影響はありますか。",
      "森野：あります。執筆中は、架空のバンドの「灯台守」のアルバムをずっと流しています。彼らの歌詞の、言葉を削っていく感じに強く影響を受けました。",
      "――最近はどんな映画を観ていますか。",
      "森野：海野一郎監督の作品を、古いものから順に観直しています。台詞の少ない場面の撮り方が好きで、ファンだと言ってよいと思います。",
      "――最後に、これから書きたいものを教えてください。",
      "森野：海辺の町で、同じ本を読んでいる二人の話を書きたいと思っています。まだ題名も決まっていませんが、少しずつ書き始めています。",
    ];
    expect(result).toEqual({
      ok: true,
      page: {
        url: "https://news.example/culture/morino",
        title: "架空のインタビュー：小説家・森野しずくに聞く | 架空ニュース",
        lang: "ja",
        paragraphs,
        text: paragraphs.join("\n\n"),
      },
    });
  });

  it("<div> の中を <br> で区切った記事は、<br> を段落の区切りとして読む", async () => {
    const fetcher = fetcherFor([
      { url: "https://mag.example/robots.txt", status: 404, body: "" },
      {
        url: "https://mag.example/talk/1",
        headers: HTML,
        body: readFixture("web/br-article.html"),
      },
    ]);
    const result = await fetcher.fetchPage("https://mag.example/talk/1");
    if (!result.ok) throw new Error(result.message);
    expect(result.page.paragraphs).toEqual([
      "架空マガジン",
      "この記事は、テストのために書いた架空の対談です。登場する人物と発言は、すべて架空のものです。",
      "――星原さんが音楽を始めたきっかけは何でしたか。",
      "星原：中学生のときに、ラジオで架空のピアニストの水無月透さんの演奏を聴いたことです。それから毎日のように聴いていて、いまでもいちばん尊敬している音楽家です。",
      "――本はよく読みますか。",
      "星原：森野しずくさんの小説が好きで、新しい本が出るたびに買っています。ツアーの移動中に読むことが多いですね。",
      "――次の作品について教えてください。",
      "星原：冬の海をテーマにしたアルバムを作っています。春には届けられると思います。",
      "架空マガジン",
    ]);
    expect(result.page.title).toBe("架空の対談：音楽家・星原ルカ");
  });

  it("Shift_JIS の記事を Content-Type の文字コードで読む", async () => {
    // 「好き」の Shift_JIS
    const sjis = new Uint8Array([0x8d, 0x44, 0x82, 0xab]);
    const html = `<html><body><p>${"x".repeat(10)}</p></body></html>`;
    const fetchImpl = async (url: string) =>
      url.endsWith("/robots.txt")
        ? new Response("", { status: 404 })
        : new Response(new Blob([html.slice(0, 15), sjis, html.slice(15)]), {
            headers: { "content-type": "text/html; charset=Shift_JIS" },
          });
    const result = await new HttpPageFetcher({ fetchImpl }).fetchPage("https://sjis.example/a");
    if (!result.ok) throw new Error(result.message);
    expect(result.page.text).toBe(`好き${"x".repeat(10)}`);
  });

  it.each([
    [
      "robots.txt で禁止されたパス",
      "https://news.example/private/a",
      [ROBOTS_OK],
      "robots_disallowed",
      null,
    ],
    [
      "robots.txt が 5xx（読めないので禁止とみなす）",
      "https://down.example/a",
      [{ url: "https://down.example/robots.txt", status: 503, body: "" }],
      "robots_disallowed",
      503,
    ],
    [
      "記事が 404",
      "https://news.example/gone",
      [ROBOTS_OK, { url: "https://news.example/gone", status: 404, headers: HTML, body: "" }],
      "http_error",
      404,
    ],
    [
      "HTML ではない",
      "https://news.example/a.pdf",
      [
        ROBOTS_OK,
        {
          url: "https://news.example/a.pdf",
          headers: { "content-type": "application/pdf" },
          body: "%PDF",
        },
      ],
      "unsupported_content",
      200,
    ],
    [
      "本文がない",
      "https://news.example/empty",
      [
        ROBOTS_OK,
        { url: "https://news.example/empty", headers: HTML, body: "<html><body></body></html>" },
      ],
      "empty",
      200,
    ],
  ] as const)("%s は取得しない", async (_, url, entries, reason, status) => {
    const result = await fetcherFor([...entries]).fetchPage(url);
    expect(result).toMatchObject({ ok: false, reason, status });
  });

  it("通信に失敗したら network を返す（robots.txt の失敗は禁止とみなす）", async () => {
    const down = new HttpPageFetcher({ fetchImpl: () => Promise.reject(new Error("ECONNRESET")) });
    expect(await down.fetchPage("https://a.example/")).toMatchObject({
      ok: false,
      reason: "robots_disallowed",
    });
    const pageDown = new HttpPageFetcher({
      fetchImpl: (url) =>
        url.endsWith("/robots.txt")
          ? Promise.resolve(new Response(""))
          : Promise.reject(new Error("ECONNRESET")),
    });
    expect(await pageDown.fetchPage("https://a.example/x")).toMatchObject({
      ok: false,
      reason: "network",
    });
  });

  it.each([
    ["URL でない", "not a url", "http_error"],
    ["http(s) でない", "ftp://a.example/x", "unsupported_content"],
  ] as const)("%s ものは取得しない", async (_, url, reason) => {
    const fetcher = new HttpPageFetcher({
      fetchImpl: () => Promise.reject(new Error("呼ばれないはず")),
    });
    expect(await fetcher.fetchPage(url)).toMatchObject({ ok: false, reason });
  });
});
