// TextStore ポートの実装。本文と抽出の出力を、root の下のファイルに保存する（data/ は gitignore。docs/spec/data.md#キャッシュ）
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import type { TextStore } from "../../app/ports/jobs.ts";

export class FileTextStore implements TextStore {
  readonly #root: string;

  /** root: パスの基準のフォルダ（CLI では作業フォルダ） */
  constructor(root: string) {
    this.#root = root;
  }

  #resolve(path: string): string {
    const rel = normalize(path);
    // data/ の外に書かないように、絶対パスと「..」を拒む
    if (isAbsolute(rel) || rel.split(sep).includes("..")) {
      throw new Error(`保存先のパスが不正です: ${path}`);
    }
    return join(this.#root, rel);
  }

  write(path: string, text: string): void {
    const full = this.#resolve(path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text, "utf8");
  }

  read(path: string): string | null {
    try {
      return readFileSync(this.#resolve(path), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }
}
