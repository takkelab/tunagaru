// プロンプトの全文のスナップショット（docs/spec/testing.md#スナップショット）。入力は架空の本文
import { describe, expect, it } from "vitest";
import {
  buildExtractionUserMessage,
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM_PROMPT,
} from "./extraction-prompt.ts";

describe("抽出のプロンプト", () => {
  it("システムプロンプトの全文", () => {
    expect(EXTRACTION_SYSTEM_PROMPT).toMatchSnapshot();
  });

  it("ユーザー入力の組み立て（記事）", () => {
    expect(
      buildExtractionUserMessage({
        kind: "url",
        title: "架空のインタビュー",
        subjectNames: ["森野しずく"],
        excerpt: "森野：川辺みどりの小説が好きです。\n\n…\n\n森野：灯台守に影響を受けました。",
      }),
    ).toMatchSnapshot();
  });

  it("ユーザー入力の組み立て（貼り付け、題名と取材対象なし）", () => {
    expect(
      buildExtractionUserMessage({ kind: "paste", title: null, subjectNames: [], excerpt: "本文" }),
    ).toMatchSnapshot();
  });

  // docs/spec/data.md#好きにするものしないもの の規則が入っていること（ADR 0026）
  it.each([
    ["対象は本・音楽・映画・マンガの作り手", "本・音楽・映画・マンガの作り手"],
    ["映画は監督、マンガは作者で、作品を添える", "映画は監督を、マンガは作者を object_name にし"],
    ["企画の選曲は likes", "記事の企画で本人が選んだ曲（プレイリスト、選曲）は likes にする"],
    ["共作者を褒めるだけの発言は抜き出さない", "褒めるだけの発言は、抜き出さない"],
    ["仕事の前から好きなら likes", "一緒に仕事をする前から好きだったと分かる発言"],
    [
      "人柄を褒める発言は抜き出さない",
      "人柄を褒める発言（「相方の好きなところ」など）は、抜き出さない",
    ],
    ["quote は本文からそのまま写す", "本文から、そのまま写した部分"],
  ])("規則: %s", (_, phrase) => {
    expect(EXTRACTION_SYSTEM_PROMPT).toContain(phrase);
  });

  it("prompt_version はプロンプトの内容ハッシュの先頭12桁", () => {
    expect(EXTRACTION_PROMPT_VERSION).toMatch(/^[0-9a-f]{12}$/);
    expect(EXTRACTION_PROMPT_VERSION).toMatchSnapshot();
  });
});
