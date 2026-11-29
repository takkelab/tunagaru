import { describe, expect, it } from "vitest";
import { SYNTHETIC_NAME } from "./anthropic-synthetic.ts";
import { loadCassette } from "./cassette.ts";
import { buildSyntheticCassette } from "./make-anthropic-synthetic.ts";

describe("synthetic の Anthropic cassette", () => {
  it("コミット済みの cassette が、いまの SDK の送るリクエストと一致する（ずれたら node tools/cassette/make-anthropic-synthetic.ts で作り直す）", async () => {
    expect(await buildSyntheticCassette()).toEqual(loadCassette(SYNTHETIC_NAME));
  });
});
