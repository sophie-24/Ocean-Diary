// npm run test:places — search over the real data/places/places-v1.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildIndex, divePointsIn, normalize, searchPlaces, toPlaces, type PlaceRow } from "./placeSearch.ts";

const file = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../data/places/places-v1.json", import.meta.url)), "utf8"),
) as { places: PlaceRow[] };
const index = buildIndex(toPlaces(file.places));
const top = (q: string) => searchPlaces(index, q, 5)[0];

test("normalize strips accents/spaces but keeps Hangul", () => {
  assert.equal(normalize("Roatán Island"), "roatanisland");
  assert.equal(normalize("문 섬"), "문섬");
});

test("famous Korean dive points are found by Korean name", () => {
  for (const q of ["문섬", "범섬", "섶섬", "울릉도", "독도", "고성", "양양", "거제", "통영", "홍도", "차귀도", "왕돌초", "속초"]) {
    const p = top(q);
    assert.ok(p, `no result for ${q}`);
    assert.ok(p.lat > 33 && p.lat < 39 && p.lng > 124 && p.lng < 132, `${q} → ${p.name} (${p.lat},${p.lng}) is not in Korea`);
  }
});

test("countries and islands", () => {
  assert.equal(top("필리핀")?.kind, "country");
  assert.equal(top("이집트")?.kind, "country");
  assert.equal(top("몰디브")?.kind, "country");
  const bohol = top("보홀섬");
  assert.ok(bohol && /보홀/.test(bohol.name), "보홀섬 should strip 섬 and find 보홀");
  assert.ok(top("시파단"));
  assert.ok(top("Sipadan"));
  assert.ok(top("코모도"));
  assert.ok(top("블루코너"));
});

test("world dive points from OSM/Wikidata by their own names", () => {
  assert.ok(searchPlaces(index, "Thistlegorm").length > 0);
  assert.ok(searchPlaces(index, "Blue Corner").length > 0);
});

test("dive pins inside a bounding box", () => {
  const jeju = divePointsIn(index.places, { minLat: 33.1, maxLat: 33.6, minLng: 126.1, maxLng: 127.0 });
  assert.ok(jeju.some((p) => p.name === "문섬"));
  const fiji = divePointsIn(index.places, { minLat: -20, maxLat: -15, minLng: 177, maxLng: -178 });
  assert.ok(Array.isArray(fiji));
});
