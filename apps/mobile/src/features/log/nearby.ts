// "현재 위치로" on the log form: turn one GPS fix into nearby dive point names + a region label.
// Everything here runs on the device against bundled data (places-v1.json, siteCoords.ts).
// The coordinates are never stored and never sent to the server: only the names the diver
// picks end up in the log (the API rejects coordinate keys in details by design).
import type { Place } from "../../data/placeSearch";

export type LatLng = { lat: number; lng: number };

/** A dive point near the diver. `siteNo` is set for 명소 (stamp sites, siteCoords.ts keys). */
export type NearbyPoint = { name: string; region: string; km: number; siteNo?: string };

export type NearbyResult = { region: string; points: NearbyPoint[] };

/** Candidate stamp site: catalog no + its coordinate + labels. */
export type StampSite = LatLng & { no: string; name: string; country: string; region: string };

const DIVE_POINT_KM = 8; // a boat ride from where the diver is standing
const AREA_KM = 40; // "세부 말라파스쿠아" style dive areas
const PLACE_KM = 25; // fallback towns / islands for the region label

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Region label in the form's own style: "필리핀, 세부 말라파스쿠아". */
function label(country: string, name: string) {
  if (!country) return name;
  if (!name || name === country) return country;
  return `${country}, ${name}`;
}

/**
 * Region label for an area / island / town row, without repeating words:
 * 서귀포 (대한민국 · 제주) → "대한민국, 제주 서귀포"; 서귀포항 (대한민국 · 제주 서귀포) → "대한민국, 제주 서귀포항";
 * 말라파스쿠아 (필리핀) → "필리핀, 말라파스쿠아".
 */
function placeLabel(p: Place): string {
  const [country = "", middle = ""] = p.sub.split("·").map((s) => s.trim());
  const words = middle.split(/\s+/).filter(Boolean);
  const last = words[words.length - 1];
  let name = p.name;
  if (middle.includes(p.name)) name = middle;
  else if (last && p.name.includes(last)) name = [...words.slice(0, -1), p.name].join(" ");
  else if (middle) name = `${middle} ${p.name}`;
  return label(country, name);
}

/** "대한민국 · 제주 서귀포" → "대한민국, 제주 서귀포". */
const subLabel = (sub: string) => sub.split("·").map((s) => s.trim()).filter(Boolean).join(", ");

// OSM has placeholder names ("Dive Site", "Diving spot 2", training pools) that mean nothing in a log.
const GENERIC = /^(dive|diving|snorkel(ing)?)\s*(site|spot|point|area)?\s*\d*$|training|confined water|^\d+$/i;
const useful = (name: string) => name.trim().length > 1 && !GENERIC.test(name.trim());

export function findNearby(pos: LatLng, places: Place[], stampSites: StampSite[] = [], limit = 4): NearbyResult {
  const near: { p: Place; km: number }[] = [];
  let area: { p: Place; km: number } | null = null;
  let fallback: { p: Place; km: number } | null = null;

  // Cheap box filter before the trig (16k rows): 1° lat ≈ 111 km.
  const box = AREA_KM / 111 + 0.1;
  for (const p of places) {
    if (Math.abs(p.lat - pos.lat) > box) continue;
    const km = distanceKm(pos, p);
    if (p.kind === "kr" || p.kind === "spot" || p.kind === "dive") {
      if (km <= DIVE_POINT_KM && useful(p.name)) near.push({ p, km });
    }
    else if (p.kind === "area" && km <= AREA_KM && (!area || km < area.km)) area = { p, km };
    else if ((p.kind === "island" || p.kind === "city") && km <= PLACE_KM && (!fallback || km < fallback.km)) fallback = { p, km };
  }

  const points: NearbyPoint[] = [];
  for (const s of stampSites) {
    const km = distanceKm(pos, s);
    if (km <= DIVE_POINT_KM) points.push({ name: s.name, region: label(s.country, s.region), km, siteNo: s.no });
  }
  near.sort((a, b) => a.km - b.km);
  const seen = new Set(points.map((x) => x.name.replace(/\s/g, "")));
  for (const { p, km } of near) {
    const key = p.name.replace(/\s/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    points.push({ name: p.name, region: subLabel(p.sub), km });
  }
  points.sort((a, b) => a.km - b.km);

  let region = "";
  if (area) region = placeLabel(area.p);
  else if (fallback) region = placeLabel(fallback.p);
  else if (points[0]) region = points[0].region;

  return { region, points: points.slice(0, limit) };
}

export const formatKm = (km: number) => (km < 1 ? `${Math.max(10, Math.round((km * 1000) / 10) * 10)}m` : `${km.toFixed(1)}km`);
