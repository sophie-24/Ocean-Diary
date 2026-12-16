/// <reference types="node" />
/**
 * Unit tests for the 나의 바다 casting. Run from apps/mobile:
 *   npm run test:sea
 * (Node's built-in test runner with type stripping; no extra packages.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_GIANTS,
  SEA_TARGET,
  canSwim,
  composeSea,
  countryOfPlace,
  isGiant,
  pickResidents,
  seaWidth,
  type SeaMark,
  type SeaSpecies,
} from "./composeSea.ts";

type Raw = { no: string; group: string; art: string; art_key: string; length_cm?: number | null; behavior?: string; school?: boolean; regions?: string[] };
const raw = JSON.parse(readFileSync(new URL("../../../../../data/species/species-v3.json", import.meta.url), "utf8")) as { species: Raw[] };
const catalog: SeaSpecies[] = raw.species.map((s) => ({
  no: s.no,
  group: s.group,
  art: s.art === "Y" ? s.art_key : null,
  lengthCm: s.length_cm ?? null,
  behavior: (s.behavior ?? "hover") as SeaSpecies["behavior"],
  school: !!s.school,
  regions: s.regions ?? [],
}));
const byNo = new Map(catalog.map((s) => [s.no, s]));

function collection(entries: [string, string][]): Map<string, SeaMark> {
  return new Map(entries.map(([no, date]) => [no, { no, latestSeen: date, firstSeen: date, count: 1 }]));
}

test("every illustrated species has sea traits", () => {
  for (const s of raw.species.filter((x) => x.art === "Y")) {
    assert.ok(typeof s.length_cm === "number" && s.length_cm > 0, `length_cm missing for ${s.no}`);
    assert.ok(["cruise", "hover", "bottom", "fixed"].includes(s.behavior ?? ""), `behavior missing for ${s.no}`);
  }
});

test("size follows 13.6 × length^0.41", () => {
  // Spec examples, ±2 px for rounding.
  for (const [cm, px] of [[1200, 250], [350, 150], [35, 59], [6, 28]]) assert.ok(Math.abs(seaWidth(cm) - px) <= 2, `${cm}cm → ${seaWidth(cm)}`);
});

test("a brand-new diver sees a full sea of visitors", () => {
  const sea = composeSea({ catalog, collection: new Map(), day: 20000 });
  assert.equal(sea.actors.length, SEA_TARGET);
  assert.equal(sea.residents, 0);
  assert.ok(sea.actors.every((a) => a.role === "visitor"));
});

test("the starter is a resident and is not taken from 도감 counts", () => {
  const sea = composeSea({ catalog, collection: new Map(), starterNo: "072", day: 20000 });
  assert.equal(sea.actors.length, SEA_TARGET);
  const starter = sea.actors.filter((a) => a.role === "starter");
  assert.equal(starter.length, 1);
  assert.equal(starter[0].no, "072");
  assert.equal(sea.residents, 1);
  assert.equal(sea.country, byNo.get("072")!.regions[0]);
});

test("logging a dive turns visitors into residents without shrinking the sea", () => {
  const before = composeSea({ catalog, collection: new Map(), starterNo: "037", country: "필리핀", day: 20000 });
  const met = collection([
    ["026", "2026-12-10"],
    ["027", "2026-12-10"],
    ["007", "2026-12-10"],
  ]);
  const after = composeSea({ catalog, collection: met, starterNo: "037", country: "필리핀", day: 20000 });
  assert.equal(after.actors.length, before.actors.length);
  assert.equal(after.residents, 4);
  for (const no of ["026", "027", "007"]) assert.equal(after.actors.find((a) => a.no === no)?.role, "resident");
  // A met species never shows up as a visitor too.
  assert.equal(new Set(after.actors.map((a) => a.no)).size, after.actors.length);
});

test("more than 12 residents rotate daily but the latest dive always stays", () => {
  const swimmers = catalog.filter(canSwim).slice(0, 30);
  const entries: [string, string][] = swimmers.map((s, i) => [s.no, i < 2 ? "2026-12-14" : "2026-11-01"]);
  const met = collection(entries);
  const day1 = pickResidents({ catalog, collection: met, day: 20000 }, SEA_TARGET);
  const day2 = pickResidents({ catalog, collection: met, day: 20001 }, SEA_TARGET);
  assert.equal(day1.length, SEA_TARGET);
  assert.ok(day1.includes(swimmers[0].no) && day1.includes(swimmers[1].no));
  assert.ok(day2.includes(swimmers[0].no) && day2.includes(swimmers[1].no));
  assert.notDeepEqual(day1, day2);
  const sea = composeSea({ catalog, collection: met, day: 20000 });
  assert.equal(sea.visitors, 0);
  assert.equal(sea.actors.length, SEA_TARGET);
});

test("no more than two giants on screen, and they stay far", () => {
  const giants = catalog.filter((s) => canSwim(s) && isGiant(s)).slice(0, 6);
  const met = collection(giants.map((s) => [s.no, "2026-12-01"] as [string, string]));
  const sea = composeSea({ catalog, collection: met, day: 20000 });
  const onScreen = sea.actors.filter((a) => isGiant(byNo.get(a.no)!));
  assert.ok(onScreen.length <= MAX_GIANTS);
  assert.ok(onScreen.every((a) => a.layer === "far" && a.pass));
  assert.equal(sea.actors.length, SEA_TARGET);
});

test("tiny (≤2 cm) and sessile species never swim", () => {
  const met = collection([
    ["123", "2026-12-01"], // 폰토피그미해마 1.7 cm
    ["154", "2026-12-01"], // 뇌산호
  ]);
  const sea = composeSea({ catalog, collection: met, day: 20000 });
  assert.ok(!sea.actors.some((a) => a.no === "123" || a.no === "154"));
});

test("same inputs give the same sea", () => {
  const a = composeSea({ catalog, collection: new Map(), country: "대한민국", day: 20123 });
  const b = composeSea({ catalog, collection: new Map(), country: "대한민국", day: 20123 });
  assert.deepEqual(a, b);
});

test("visitors come from the last dive country", () => {
  const sea = composeSea({ catalog, collection: new Map(), country: "대한민국", day: 20000 });
  const local = sea.actors.filter((a) => byNo.get(a.no)!.regions.includes("대한민국"));
  assert.ok(local.length >= SEA_TARGET - 2, `only ${local.length} Korean visitors`);
});

test("free-text log places resolve to a country", () => {
  const countries = [
    { nameKo: "필리핀", notableSites: ["세부", "보홀"] },
    { nameKo: "대한민국", notableSites: ["제주도"] },
  ];
  assert.equal(countryOfPlace("세부 말라파스쿠아", countries), "필리핀");
  assert.equal(countryOfPlace("제주 서귀포 문섬", countries), "대한민국");
  assert.equal(countryOfPlace("오키나와 게라마", countries), "일본");
  assert.equal(countryOfPlace("어딘가", countries), null);
});
