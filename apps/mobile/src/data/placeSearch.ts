// Pure search over the place gazetteer (data/places/places-v1.json). No React / RN imports so
// it runs under `node --test` (npm run test:places). The JSON is loaded by src/data/places.ts.

export type PlaceKind = "kr" | "spot" | "area" | "island" | "country" | "region" | "sea" | "dive" | "city";

/** One row of places-v1.json: [name, aliases(";"), lat, lng, kind, sub, delta]. */
export type PlaceRow = [string, string, number, number, string, string, number];

export type Place = {
  id: number;
  name: string;
  aliases: string[];
  lat: number;
  lng: number;
  kind: PlaceKind;
  /** Country (or "대한민국 · 제주 서귀포", "나라", "바다"...). */
  sub: string;
  /** Map latitudeDelta to show the place at a sensible zoom. */
  delta: number;
};

export const KIND_LABEL: Record<PlaceKind, string> = {
  kr: "국내 다이빙 포인트",
  spot: "다이빙 명소",
  dive: "다이빙 포인트",
  area: "다이빙 지역",
  island: "섬",
  country: "나라",
  region: "지역",
  sea: "바다",
  city: "도시",
};

/** Kinds that are actual places to dive — drawn as small pins when the map is zoomed in. */
export const DIVE_KINDS: ReadonlySet<PlaceKind> = new Set<PlaceKind>(["kr", "spot", "dive"]);

// Ties go to what a Korean diver most likely means.
const KIND_BONUS: Record<PlaceKind, number> = {
  kr: 14,
  spot: 12,
  country: 11,
  area: 9,
  island: 8,
  sea: 5,
  dive: 4,
  region: 3,
  city: 2,
};

const KINDS = new Set<string>(Object.keys(KIND_LABEL));

/** Lower-case, strip accents and spaces/punctuation; keeps Hangul composed. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s\-_'’`.,()·/]+/g, "");
}

// "보홀섬" → "보홀", "시밀란 제도" → "시밀란", "Koh Tao island" → "kohtao".
const SUFFIX = /(섬|제도|군도|열도|환초|해변|해수욕장|비치|다이빙포인트|다이빙|포인트|islands?|isl|atoll|beach|divesite)$/;
// "꼬따오" / "코타오", "세부섬" etc. are handled via aliases in the data.

export function toPlaces(rows: PlaceRow[]): Place[] {
  const out: Place[] = [];
  rows.forEach((r, id) => {
    const kind = KINDS.has(r[4]) ? (r[4] as PlaceKind) : "city";
    out.push({
      id,
      name: r[0],
      aliases: r[1] ? r[1].split(";").filter(Boolean) : [],
      lat: r[2],
      lng: r[3],
      kind,
      sub: r[5],
      delta: r[6],
    });
  });
  return out;
}

export type PlaceIndex = { places: Place[]; keys: string[][] };

export function buildIndex(places: Place[]): PlaceIndex {
  return { places, keys: places.map((p) => [p.name, ...p.aliases].map(normalize).filter(Boolean)) };
}

function matchScore(keys: string[], q: string): number {
  let best = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const aliasPenalty = i === 0 ? 0 : 4;
    let s = 0;
    if (k === q) s = 100;
    else if (k.startsWith(q)) s = 70 - Math.min(15, k.length - q.length);
    else if (q.length >= 2 && k.includes(q)) s = 40;
    if (s) best = Math.max(best, s - aliasPenalty);
  }
  return best;
}

/** Best matches for a typed query, best first. */
export function searchPlaces(index: PlaceIndex, query: string, limit = 40): Place[] {
  const q = normalize(query);
  if (!q) return [];
  const stripped = q.replace(SUFFIX, "");
  const alt = stripped && stripped !== q && stripped.length >= 2 ? stripped : null;
  const hits: { p: Place; s: number }[] = [];
  const { places, keys } = index;
  for (let i = 0; i < places.length; i++) {
    let s = matchScore(keys[i], q);
    if (alt) s = Math.max(s, matchScore(keys[i], alt) - 6);
    if (s > 0) hits.push({ p: places[i], s: s + KIND_BONUS[places[i].kind] });
  }
  hits.sort((a, b) => b.s - a.s || a.p.name.length - b.p.name.length);
  // The same name at nearly the same spot (e.g. 우도 as island + curated) only once.
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const h of hits) {
    const key = `${normalize(h.p.name)}@${Math.round(h.p.lat * 5)},${Math.round(h.p.lng * 5)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h.p);
    if (out.length >= limit) break;
  }
  return out;
}

export type Bounds = { minLat: number; maxLat: number; minLng: number; maxLng: number };

/** Dive points inside the visible map, for drawing small pins when zoomed in. */
export function divePointsIn(places: Place[], b: Bounds, limit = 150): Place[] {
  const out: Place[] = [];
  const wraps = b.minLng > b.maxLng; // region crosses the antimeridian
  for (const p of places) {
    if (!DIVE_KINDS.has(p.kind)) continue;
    if (p.lat < b.minLat || p.lat > b.maxLat) continue;
    const inLng = wraps ? p.lng >= b.minLng || p.lng <= b.maxLng : p.lng >= b.minLng && p.lng <= b.maxLng;
    if (!inLng) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}
