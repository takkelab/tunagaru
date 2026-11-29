import { describe, expect, it } from "vitest";
import {
  creatorRolesFor,
  decideEntityCandidate,
  decideOne,
  decideWorkCandidate,
  type EntityFacts,
  isCreatorLike,
  type WorkFacts,
} from "./resolution.ts";

const NOVELIST = "Q6625963";
const ACTOR = "Q33999";
const ROCK_BAND = "Q5741069";
const HUMAN = "Q5";
const FILM = "Q11424";
const NOVEL = "Q7725634";

const person = (qid: string, occupations: string[]): EntityFacts => ({
  qid,
  instanceOf: [HUMAN],
  occupations,
});

describe("isCreatorLike", () => {
  it.each<[string, EntityFacts, boolean]>([
    ["小説家", person("Q1", [NOVELIST]), true],
    ["俳優だけ", person("Q2", [ACTOR]), false],
    ["俳優で小説家", person("Q3", [ACTOR, NOVELIST]), true],
    ["ロックバンド（職業なし）", { qid: "Q4", instanceOf: [ROCK_BAND], occupations: [] }, true],
    ["何もない", { qid: "Q5", instanceOf: [], occupations: [] }, false],
  ])("%s → %s", (_, facts, expected) => {
    expect(isCreatorLike(facts)).toBe(expected);
  });
});

describe("decideOne", () => {
  it.each<[string, string[], ReturnType<typeof decideOne<string>>]>([
    ["0件", [], { kind: "undecided", candidates: [] }],
    ["1件", ["a"], { kind: "decided", value: "a" }],
    ["同じものが2回", ["a", "a"], { kind: "decided", value: "a" }],
    ["2件", ["a", "b"], { kind: "undecided", candidates: ["a", "b"] }],
  ])("%s", (_, input, expected) => {
    expect(decideOne(input, (x) => x)).toEqual(expected);
  });
});

describe("decideEntityCandidate", () => {
  it("作り手らしい候補が1件なら決まる（同名の俳優は除く）", () => {
    const novelist = person("Q10", [NOVELIST]);
    expect(decideEntityCandidate([person("Q11", [ACTOR]), novelist])).toEqual({
      kind: "decided",
      value: novelist,
    });
  });

  it("作り手らしい候補が2件なら決まらない", () => {
    const a = person("Q10", [NOVELIST]);
    const b = person("Q12", [NOVELIST]);
    expect(decideEntityCandidate([a, b])).toEqual({ kind: "undecided", candidates: [a, b] });
  });

  it("作り手らしい候補がなければ、元の候補を残して決まらない", () => {
    const actor = person("Q11", [ACTOR]);
    expect(decideEntityCandidate([actor, actor])).toEqual({
      kind: "undecided",
      candidates: [actor],
    });
  });
});

const work = (qid: string, instanceOf: string[], creators: WorkFacts["creators"]): WorkFacts => ({
  qid,
  instanceOf,
  creators,
});

describe("creatorRolesFor", () => {
  it.each<[string, WorkFacts, string[]]>([
    ["小説の著者", work("W1", [NOVEL], [{ role: "author", qid: "Q1" }]), ["author"]],
    ["別の人の小説", work("W2", [NOVEL], [{ role: "author", qid: "Q9" }]), []],
    ["映画の監督", work("W3", [FILM], [{ role: "director", qid: "Q1" }]), ["director"]],
    ["映画の原作者（監督ではない）", work("W4", [FILM], [{ role: "author", qid: "Q1" }]), []],
    [
      "作詞と作曲",
      work(
        "W5",
        [],
        [
          { role: "lyricist", qid: "Q1" },
          { role: "composer", qid: "Q1" },
        ],
      ),
      ["lyricist", "composer"],
    ],
  ])("%s", (_, w, expected) => {
    expect(creatorRolesFor(w, "Q1")).toEqual(expected);
  });
});

describe("decideWorkCandidate", () => {
  it("題名が同じでも、作り手が違う候補は選ばない", () => {
    const mine = work("W1", [NOVEL], [{ role: "author", qid: "Q1" }]);
    const other = work("W2", [NOVEL], [{ role: "author", qid: "Q9" }]);
    expect(decideWorkCandidate([other, mine], "Q1")).toEqual({ kind: "decided", value: mine });
  });

  it("映画は監督で絞る", () => {
    const adaptation = work("W3", [FILM], [{ role: "author", qid: "Q1" }]);
    const directed = work("W4", [FILM], [{ role: "director", qid: "Q1" }]);
    expect(decideWorkCandidate([adaptation, directed], "Q1")).toEqual({
      kind: "decided",
      value: directed,
    });
  });

  it("その主体の作品が2件なら決まらない", () => {
    const a = work("W1", [NOVEL], [{ role: "author", qid: "Q1" }]);
    const b = work("W5", [NOVEL], [{ role: "author", qid: "Q1" }]);
    expect(decideWorkCandidate([a, b], "Q1")).toEqual({ kind: "undecided", candidates: [a, b] });
  });
});
