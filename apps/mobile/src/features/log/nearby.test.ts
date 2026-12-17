// npm run test:nearby — "현재 위치로" lookups over the real data/places/places-v1.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { toPlaces, type PlaceRow } from "../../data/placeSearch.ts";
import { distanceKm, findNearby, formatKm, type StampSite } from "./nearby.ts";

const file = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../../data/places/places-v1.json", import.meta.url)), "utf8"),
) as { places: PlaceRow[] };
const places = toPlaces(file.places);

test("distance is roughly right", () => {
  // 서귀포항 → 문섬 ≈ 1.5 km
  const km = distanceKm({ lat: 33.2399, lng: 126.5642 }, { lat: 33.2263, lng: 126.5659 });
  assert.ok(km > 1.2 && km < 1.8, String(km));
});

test("서귀포항: 문섬·새섬 nearby, region in the form's style", () => {
  const r = findNearby({ lat: 33.2399, lng: 126.5642 }, places);
  const names = r.points.map((p) => p.name);
  assert.ok(names.includes("문섬"), names.join());
  assert.ok(names.includes("새섬"), names.join());
  assert.ok(r.region.startsWith("대한민국, "), r.region);
  assert.ok(r.region.includes("서귀포"), r.region);
  assert.ok(r.points.every((p, i, a) => i === 0 || a[i - 1].km <= p.km));
});

test("stamp site near the diver comes with its catalog no", () => {
  const site: StampSite = { no: "23", name: "가토 섬 동굴", country: "필리핀", region: "세부 말라파스쿠아", lat: 11.3, lng: 123.98 };
  const r = findNearby({ lat: 11.31, lng: 123.985 }, places, [site]);
  const hit = r.points.find((p) => p.siteNo === "23");
  assert.ok(hit, JSON.stringify(r));
  assert.ok(r.region.startsWith("필리핀"), r.region);
});

test("open ocean: nothing nearby, no made-up region", () => {
  const r = findNearby({ lat: 0, lng: -140 }, places);
  assert.deepEqual(r, { region: "", points: [] });
});

test("result never carries coordinates", () => {
  const r = findNearby({ lat: 33.2399, lng: 126.5642 }, places);
  assert.ok(!/lat|lng|latitude|longitude/.test(JSON.stringify(r)));
});

test("formatKm", () => {
  assert.equal(formatKm(0.234), "230m");
  assert.equal(formatKm(3.456), "3.5km");
});
