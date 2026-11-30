import { describe, expect, it } from "vitest";
import { LAYER, schemas } from "./index.ts";

describe("shared/contract", () => {
  it("層の名前を export する", () => {
    expect(LAYER).toBe("shared/contract");
  });

  it("登録したスキーマの一覧", () => {
    const names = Object.keys(schemas);
    expect(names[0]).toBe("extraction-output");
    // API のスキーマは api- で始める（schema/ の生成物の名前になる）
    expect(names.slice(1).every((n) => n.startsWith("api-"))).toBe(true);
    expect(names).toContain("api-error");
  });
});
