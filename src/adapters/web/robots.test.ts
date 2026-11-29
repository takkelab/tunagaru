import { describe, expect, it } from "vitest";
import { isAllowedByRobots } from "./robots.ts";

const TOKEN = "tunagaru/0.1";

describe("isAllowedByRobots", () => {
  it.each([
    ["空の robots.txt", "", "/a", true],
    ["すべて禁止", "User-agent: *\nDisallow: /", "/a", false],
    ["空の Disallow はすべて許可", "User-agent: *\nDisallow:", "/a", true],
    ["前方一致で禁止", "User-agent: *\nDisallow: /private", "/private/x", false],
    ["一致しないパスは許可", "User-agent: *\nDisallow: /private", "/public", true],
    ["長い Allow が優先", "User-agent: *\nDisallow: /a\nAllow: /a/b", "/a/b/c", true],
    ["長い Disallow が優先", "User-agent: *\nAllow: /a\nDisallow: /a/b", "/a/b/c", false],
    ["同じ長さなら Allow", "User-agent: *\nDisallow: /a\nAllow: /a", "/a", true],
    ["* は任意の文字列", "User-agent: *\nDisallow: /*.pdf", "/docs/x.pdf", false],
    ["$ は行末", "User-agent: *\nDisallow: /*.pdf$", "/docs/x.pdf?y=1", true],
    ["クエリも対象", "User-agent: *\nDisallow: /search?", "/search?q=1", false],
    ["コメントは無視", "User-agent: * # all\nDisallow: /a # no", "/a", false],
    ["CRLF", "User-agent: *\r\nDisallow: /a\r\n", "/a", false],
    ["他のロボットだけの禁止は関係ない", "User-agent: BadBot\nDisallow: /", "/a", true],
    [
      "自分の名前のグループを * より優先",
      "User-agent: tunagaru\nAllow: /\n\nUser-agent: *\nDisallow: /",
      "/a",
      true,
    ],
    [
      "自分の名前のグループで禁止",
      "User-agent: Tunagaru\nDisallow: /a\n\nUser-agent: *\nAllow: /",
      "/a",
      false,
    ],
    ["複数の User-agent を持つグループ", "User-agent: x\nUser-agent: *\nDisallow: /a", "/a", false],
    [
      "規則のあとの User-agent は新しいグループ",
      "User-agent: *\nDisallow: /a\nUser-agent: x\nDisallow: /b",
      "/b",
      true,
    ],
    ["正規表現の記号はそのまま扱う", "User-agent: *\nDisallow: /a+b", "/aab", true],
  ])("%s", (_, txt, path, expected) => {
    expect(isAllowedByRobots(txt, TOKEN, path)).toBe(expected);
  });
});
