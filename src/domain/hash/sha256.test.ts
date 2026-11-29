import { describe, expect, it } from "vitest";
import { sha256Hex } from "./sha256.ts";

describe("sha256Hex", () => {
  it.each([
    ["空文字", "", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    [
      "2ブロックにまたがる（FIPS 180-4 の例）",
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    ],
    [
      "日本語（UTF-8）",
      "吉本ばなな",
      "bf2d42b5b2da5cddad9b5c62b63a7f3712db22e26642d939c4abc805d3eaa549",
    ],
    [
      "1000字",
      "a".repeat(1000),
      "41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3",
    ],
  ])("%s", (_, input, expected) => {
    expect(sha256Hex(input)).toBe(expected);
  });
});
