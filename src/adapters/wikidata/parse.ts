// Wikidata の応答（wbsearchentities・wbgetentities・SPARQL）を、ポートの型に直す純粋関数

import type {
  Labels,
  WikidataEntity,
  WikidataLang,
  WikidataSearchHit,
  WikidataWork,
} from "../../app/ports/wikidata.ts";
import type { CreatorRole, WorkRelation } from "../../domain/creator-role.ts";

/** 作り手の役割と、出演（P161）に対応するプロパティ */
export const CREATOR_PROPS: Record<string, CreatorRole> = {
  P50: "author",
  P676: "lyricist",
  P86: "composer",
  P175: "performer",
  P57: "director",
};
export const WORK_PROPS: Record<string, WorkRelation> = { ...CREATOR_PROPS, P161: "cast" };
/** エンティティの取得で読むプロパティ */
export const ENTITY_PROPS = ["P31", "P106", ...Object.keys(CREATOR_PROPS), "P800"];

const LANGS: WikidataLang[] = ["ja", "en"];
const ENTITY_URI = "http://www.wikidata.org/entity/";
const PROP_URI = "http://www.wikidata.org/prop/direct/";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function parseSearch(body: unknown): WikidataSearchHit[] {
  return arr(obj(body).search).map((raw) => {
    const hit = obj(raw);
    return {
      qid: String(hit.id),
      label: str(hit.label),
      description: str(hit.description),
      matchedText: str(obj(hit.match).text),
    };
  });
}

/** SPARQL の1行（?item ?prop ?value）。値が QID でないもの（文字列など）は捨てる */
export type ClaimRow = { item: string; prop: string; value: string };

export function parseClaimRows(body: unknown): ClaimRow[] {
  const rows: ClaimRow[] = [];
  for (const raw of arr(obj(obj(body).results).bindings)) {
    const b = obj(raw);
    const item = entityId(binding(b, "item"));
    const prop = propId(binding(b, "prop"));
    const value = entityId(binding(b, "value"));
    if (item && prop && value) rows.push({ item, prop, value });
  }
  return rows;
}

/** wbgetentities（labels・descriptions・aliases・sitelinks）と SPARQL の主張を組み合わせる */
export function parseEntities(body: unknown, claims: ClaimRow[]): WikidataEntity[] {
  const out: WikidataEntity[] = [];
  for (const raw of Object.values(obj(obj(body).entities))) {
    const e = obj(raw);
    if ("missing" in e || typeof e.id !== "string") continue;
    const qid = e.id;
    const values = (prop: string) =>
      unique(claims.filter((c) => c.item === qid && c.prop === prop).map((c) => c.value));
    const sitelinks = obj(e.sitelinks);
    out.push({
      qid,
      labels: labels(e.labels),
      descriptions: labels(e.descriptions),
      aliases: LANGS.flatMap((lang) =>
        arr(obj(e.aliases)[lang]).flatMap((a) => {
          const name = str(obj(a).value);
          return name ? [{ lang, name }] : [];
        }),
      ),
      instanceOf: values("P31"),
      occupations: values("P106"),
      creators: Object.entries(CREATOR_PROPS).flatMap(([prop, role]) =>
        values(prop).map((value) => ({ role, qid: value })),
      ),
      notableWorks: values("P800"),
      wikipediaTitles: {
        ja: str(obj(sitelinks.jawiki).title),
        en: str(obj(sitelinks.enwiki).title),
      },
    });
  }
  return out;
}

/** 作品一覧の SPARQL（?work ?prop ?links ?jaLabel ?enLabel）を、作品ごとにまとめる */
export function parseWorks(body: unknown): WikidataWork[] {
  const byQid = new Map<string, WikidataWork>();
  for (const raw of arr(obj(obj(body).results).bindings)) {
    const b = obj(raw);
    const qid = entityId(binding(b, "work"));
    const relation = WORK_PROPS[propId(binding(b, "prop")) ?? ""];
    if (!qid || !relation) continue;
    const work = byQid.get(qid) ?? {
      qid,
      labels: { ja: binding(b, "jaLabel"), en: binding(b, "enLabel") },
      relations: [],
      sitelinks: Number(binding(b, "links") ?? 0),
    };
    if (!work.relations.includes(relation)) work.relations.push(relation);
    byQid.set(qid, work);
  }
  const order = Object.values(WORK_PROPS);
  return [...byQid.values()]
    .map((w) => ({
      ...w,
      relations: [...w.relations].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
    }))
    .sort((a, b) => b.sitelinks - a.sitelinks || compareQid(a.qid, b.qid));
}

function labels(v: unknown): Labels {
  const o = obj(v);
  return { ja: str(obj(o.ja).value), en: str(obj(o.en).value) };
}

function binding(b: Json, name: string): string | null {
  return str(obj(b[name]).value);
}

function entityId(uri: string | null): string | null {
  return uri?.startsWith(ENTITY_URI) && /^Q\d+$/.test(uri.slice(ENTITY_URI.length))
    ? uri.slice(ENTITY_URI.length)
    : null;
}

function propId(uri: string | null): string | null {
  return uri?.startsWith(PROP_URI) ? uri.slice(PROP_URI.length) : null;
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

export function compareQid(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1));
}
