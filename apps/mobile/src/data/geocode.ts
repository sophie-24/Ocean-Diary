// Fallback when a search isn't in our place data: ask OpenStreetMap Nominatim (free, no key)
// where it is, so the map can still move there. Called only when the user submits a search
// (never per keystroke), one request at a time, results cached — per the Nominatim usage policy
// (https://operations.osmfoundation.org/policies/nominatim/). Only the typed text is sent;
// never the user's location.

export type GeoHit = { name: string; sub: string; lat: number; lng: number; delta: number };

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
const UA = "Mola/1.0 (+https://mola-zeta.vercel.app/support)";
const cache = new Map<string, GeoHit | null>();

type NominatimResult = {
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  boundingbox?: [string, string, string, string];
};

export async function geocode(query: string, signal?: AbortSignal): Promise<GeoHit | null> {
  const q = query.trim();
  if (!q) return null;
  const key = q.toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? null;

  const url = `${ENDPOINT}?format=jsonv2&limit=1&accept-language=ko,en&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal });
  if (!res.ok) throw new Error(`geocode ${res.status}`);
  const list = (await res.json()) as NominatimResult[];
  const r = list[0];
  let hit: GeoHit | null = null;
  if (r) {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    let delta = 0.5;
    if (r.boundingbox) {
      const [s, n, w, e] = r.boundingbox.map(Number);
      const span = Math.max(n - s, (e - w) * Math.cos((lat * Math.PI) / 180));
      if (Number.isFinite(span)) delta = Math.min(40, Math.max(0.05, span * 1.3));
    }
    const parts = (r.display_name ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    hit = {
      name: r.name || parts[0] || q,
      sub: parts.length > 1 ? parts.slice(-2).reverse().join(" · ") : "",
      lat,
      lng,
      delta,
    };
  }
  cache.set(key, hit);
  return hit;
}
