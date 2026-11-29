import { describe, expect, it } from "vitest";
import { LAYER, networkFetch } from "./index.ts";

describe("adapters", () => {
  it("層の名前を export する", () => {
    expect(LAYER).toBe("adapters");
  });

  it("networkFetch は関数（テストでは呼ばない）", () => {
    expect(typeof networkFetch).toBe("function");
  });
});
