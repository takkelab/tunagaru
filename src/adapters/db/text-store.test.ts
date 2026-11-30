import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileTextStore } from "./text-store.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function store() {
  const root = mkdtempSync(join(tmpdir(), "tunagaru-texts-"));
  dirs.push(root);
  return { root, store: new FileTextStore(root) };
}

describe("FileTextStore", () => {
  it("フォルダを作って書き、読み戻す。なければ null", () => {
    const { root, store: s } = store();
    s.write("data/texts/abc.txt", "架空の本文");
    expect(readFileSync(join(root, "data", "texts", "abc.txt"), "utf8")).toBe("架空の本文");
    expect(s.read("data/texts/abc.txt")).toBe("架空の本文");
    expect(s.read("data/texts/none.txt")).toBeNull();
  });

  it.each(["../outside.txt", "data/../../outside.txt"])("root の外（%s）には書かない", (path) => {
    const { store: s } = store();
    expect(() => s.write(path, "x")).toThrow("保存先のパスが不正です");
  });
});
