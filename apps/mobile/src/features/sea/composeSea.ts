/**
 * 나의 바다 casting: who swims on the home sea today, where, how big and how.
 *
 * Pure and deterministic (same inputs + same day → same sea) so it can be unit-tested without React Native.
 * The sea is always full (~12 creatures): met species are vivid residents, the rest of the seats go to
 * faded visitors from the diver's last dive country. Logging a dive turns visitors into residents; the total
 * never drops.
 */

export type SeaRole = "resident" | "visitor" | "starter";
export type SeaLayer = "far" | "near";
export type SeaBehavior = "cruise" | "hover" | "bottom" | "fixed";

/** The slice of a catalog entry the casting needs. */
export type SeaSpecies = {
  no: string;
  group: string;
  art: string | null;
  lengthCm: number | null;
  behavior: SeaBehavior;
  school: boolean;
  regions: string[];
};

export type SeaMark = { no: string; latestSeen: string; firstSeen: string; count: number };

export type SeaInput = {
  catalog: SeaSpecies[];
  /** The diver's collection (catalog no → mark). */
  collection: ReadonlyMap<string, SeaMark> | null | undefined;
  /** First-friend species no picked in onboarding (not counted in 도감). */
  starterNo?: string | null;
  /** Country (Korean name) of the last dive; falls back to the starter's home waters. */
  country?: string | null;
  /** Days since epoch (local). Rotation unit. */
  day: number;
  /** Stage size the positions are authored for. */
  stage?: { w: number; h: number };
  /** Creatures on screen (species seats). */
  target?: number;
};

export type SeaActor = {
  /** Stable React key. */
  id: string;
  no: string;
  art: string;
  role: SeaRole;
  layer: SeaLayer;
  behavior: Exclude<SeaBehavior, "fixed">;
  /** Box size in stage px. */
  w: number;
  h: number;
  /** Start position (top-left) in stage px. */
  x: number;
  y: number;
  /** Patrol width in px (cruise/hover/bottom), or the full crossing distance for `pass`. Negative = heads left first. */
  dx: number;
  /** Seconds for one loop. */
  duration: number;
  /** Seconds to offset the loop so creatures are out of phase. */
  phase: number;
  /** Very large cruisers only cross the screen once per loop instead of patrolling. */
  pass: boolean;
  /** Fish drawn for this seat (3 for schooling species). */
  count: number;
};

export type SeaCast = {
  actors: SeaActor[];
  residents: number;
  visitors: number;
  /** Country the visitors were drawn from. */
  country: string | null;
};

export const SEA_TARGET = 12;
/** Largest species (≥ 3 m cruisers) allowed on screen at once. */
export const MAX_GIANTS = 2;
const GIANT_CM = 300;
const MIN_CM = 2;
const DEFAULT_CM = 30;
/** Visitors are seen from afar: tiny macro life would read as specks, so they only join once met. */
const MIN_VISITOR_CM = 6;
/** 자리돔 already swims around the reef as the uncounted extras school. */
export const EXTRAS_NO = "199";
/** Visitors drawn in the far layer; the rest swim mid-water so the sea isn't top-heavy. */
const FAR_VISITORS = 5;

/** Screen width in px for a real length: 13.6 × length^0.41 (whale shark 12 m → 250, lionfish 35 cm → 59, mandarin 6 cm → 28). */
export function seaWidth(lengthCm: number | null | undefined): number {
  const cm = lengthCm && lengthCm > 0 ? lengthCm : DEFAULT_CM;
  return Math.round(13.6 * Math.pow(cm, 0.41));
}

/** Box height / width. Illustrations are drawn side-on, so most fit a wide box. */
function aspect(s: SeaSpecies): number {
  if (s.group === "산호 · 자포동물") return 1;
  if (s.group === "마크로" && s.behavior === "hover") return 1; // seahorses, ghost pipefish
  if (s.group === "가오리") return 0.62;
  if (s.group === "거북이") return 0.62;
  if (s.group === "두족류" || s.group === "극피동물") return 0.8;
  return 0.5;
}

export const isGiant = (s: SeaSpecies) => s.behavior === "cruise" && (s.lengthCm ?? 0) >= GIANT_CM;

/** Can this species swim in the MVP sea? (illustrated, not sessile, bigger than 2 cm) */
export function canSwim(s: SeaSpecies | undefined): s is SeaSpecies & { art: string } {
  return !!s && !!s.art && s.behavior !== "fixed" && (s.lengthCm == null || s.lengthCm > MIN_CM);
}

// ---------- deterministic randomness ----------

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 */
export function seeded(seed: string) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: T[], rand: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------- casting ----------

/** Visitors for anyone with no dive country yet: an Indo-Pacific reef mix divers dream about. */
export const FALLBACK_VISITORS = [
  "072", // 푸른바다거북
  "037", // 흰동가리
  "017", // 리프 만타
  "027", // 라이언피쉬
  "007", // 환도상어
  "034", // 트레발리
  "031", // 가시복
  "030", // 곰치
  "026", // 만다린피쉬
  "006", // 백기흉상어
  "036", // 나비고기
  "283", // 깃대돔
  "105", // 무늬오징어
  "035", // 엔젤피쉬
  "040", // 스위트립스
  "120", // 스페니쉬 댄서
];

/**
 * Pick the residents: newest first, the latest dive always in, the rest rotating daily.
 * At most `giantCap` giants; a skipped giant's seat goes to the next resident, not to a visitor.
 */
export function pickResidents(input: SeaInput, seats: number, giantCap = MAX_GIANTS): string[] {
  const { catalog, collection, day } = input;
  if (!collection || seats <= 0) return [];
  const byNo = new Map(catalog.map((s) => [s.no, s]));
  const met = [...collection.values()].filter((m) => canSwim(byNo.get(m.no)));
  const latest = met.reduce((d, m) => (m.latestSeen > d ? m.latestSeen : d), "");
  const pinned = met.filter((m) => m.latestSeen === latest).sort((a, b) => a.no.localeCompare(b.no));
  const rest = met
    .filter((m) => m.latestSeen !== latest)
    .sort((a, b) => b.latestSeen.localeCompare(a.latestSeen) || a.no.localeCompare(b.no));
  let ordered = rest;
  if (pinned.length + rest.length > seats && rest.length) {
    // A window that slides a few steps a day, so every resident comes back regularly.
    const step = Math.max(1, seats - pinned.length);
    const start = (((day * step) % rest.length) + rest.length) % rest.length;
    ordered = rest.map((_, i) => rest[(start + i) % rest.length]);
  }
  const out: string[] = [];
  let giants = 0;
  for (const m of [...pinned, ...ordered]) {
    if (out.length >= seats) break;
    if (isGiant(byNo.get(m.no)!)) {
      if (giants >= giantCap) continue;
      giants += 1;
    }
    out.push(m.no);
  }
  return out;
}

function visitorPool(input: SeaInput, country: string | null, exclude: Set<string>): SeaSpecies[] {
  const swimmers = input.catalog.filter(
    (s) => canSwim(s) && !exclude.has(s.no) && s.no !== EXTRAS_NO && (s.lengthCm ?? DEFAULT_CM) >= MIN_VISITOR_CM,
  );
  const byCountry = country
    ? swimmers
        .filter((s) => s.regions.includes(country))
        // Species that list this country first are its signature species.
        .sort((a, b) => a.regions.indexOf(country) - b.regions.indexOf(country) || a.no.localeCompare(b.no))
    : [];
  const byNo = new Map(swimmers.map((s) => [s.no, s]));
  const fallback = FALLBACK_VISITORS.map((no) => byNo.get(no)).filter((s): s is SeaSpecies => !!s);
  const seen = new Set<string>();
  return [...byCountry, ...fallback].filter((s) => (seen.has(s.no) ? false : (seen.add(s.no), true)));
}

/** Fill `seats` with a balanced mix (some cruisers, some hoverers, some on the bottom). */
function pickVisitors(pool: SeaSpecies[], seats: number, giantsLeft: number, rand: () => number): SeaSpecies[] {
  if (seats <= 0) return [];
  // Signature species first, shuffled within the top of the list so the sea changes a little every day.
  const top = shuffle(pool.slice(0, Math.max(seats * 3, 24)), rand);
  const tail = pool.slice(Math.max(seats * 3, 24));
  const ordered = [...top, ...tail];
  const quota: Record<string, number> = { cruise: Math.ceil(seats * 0.4), hover: Math.ceil(seats * 0.4), bottom: Math.ceil(seats * 0.25) };
  const picked: SeaSpecies[] = [];
  let giants = giantsLeft;
  const take = (s: SeaSpecies, strict: boolean) => {
    if (picked.includes(s) || picked.length >= seats) return;
    if (isGiant(s) && giants <= 0) return;
    if (strict && quota[s.behavior] <= 0) return;
    picked.push(s);
    quota[s.behavior] -= 1;
    if (isGiant(s)) giants -= 1;
  };
  for (const s of ordered) take(s, true);
  for (const s of ordered) take(s, false);
  return picked;
}

/** Decide who is in today's sea. Positions come from `layoutSea`. */
export function castSea(input: SeaInput): { residents: SeaSpecies[]; visitors: SeaSpecies[]; starter: SeaSpecies | null; country: string | null } {
  const target = input.target ?? SEA_TARGET;
  const byNo = new Map(input.catalog.map((s) => [s.no, s]));
  const starterSp = input.starterNo ? byNo.get(input.starterNo) : undefined;
  const starter = canSwim(starterSp) ? starterSp : null;
  const starterMet = !!(starter && input.collection?.has(starter.no));

  const residentSeats = target - (starter && !starterMet ? 1 : 0);
  const starterGiant = starter && !starterMet && isGiant(starter) ? 1 : 0;
  const residents = pickResidents(input, residentSeats, MAX_GIANTS - starterGiant).map((no) => byNo.get(no)!);
  const giants = starterGiant + residents.filter(isGiant).length;

  const country = input.country || starter?.regions[0] || null;
  const exclude = new Set<string>([...(input.collection?.keys() ?? []), ...(starter ? [starter.no] : [])]);
  const seats = target - residents.length - (starter && !starterMet ? 1 : 0);
  const rand = seeded(`visitors:${input.day}:${country ?? ""}`);
  const visitors = pickVisitors(visitorPool(input, country, exclude), seats, MAX_GIANTS - giants, rand);
  return { residents, visitors, starter: starter && !starterMet ? starter : null, country };
}

/** Lay the cast out on the stage: layer, size, lane and swim loop for each creature. */
export function layoutSea(cast: ReturnType<typeof castSea>, input: SeaInput): SeaCast {
  const stage = input.stage ?? { w: 390, h: 700 };
  const { w: W, h: H } = stage;
  const rand = seeded(`layout:${input.day}`);
  const seats: { s: SeaSpecies; role: SeaRole }[] = [
    ...(cast.starter ? [{ s: cast.starter, role: "starter" as const }] : []),
    ...cast.residents.map((s) => ({ s, role: (s.no === input.starterNo ? "starter" : "resident") as SeaRole })),
    ...cast.visitors.map((s) => ({ s, role: "visitor" as const })),
  ];

  // Bands as fractions of the stage height (reef floor starts at ~0.8).
  const FAR = [0.2, 0.52];
  const NEAR = [0.42, 0.74];
  const FLOOR = [0.76, 0.86];

  const lanes: Record<string, SeaActor[]> = { far: [], near: [], floor: [] };
  const actors: SeaActor[] = [];
  let farVisitors = 0;
  for (const { s, role } of seats) {
    const behavior = s.behavior === "fixed" ? "bottom" : s.behavior;
    const giant = isGiant(s);
    // Residents swim close to the glass; visitors keep their distance. Giants are always far.
    const layer: SeaLayer = giant || (role === "visitor" && behavior !== "bottom" && farVisitors++ < FAR_VISITORS) ? "far" : "near";
    const scale = layer === "far" && !giant ? 0.85 : 1;
    const w = Math.max(22, Math.round(seaWidth(s.lengthCm) * scale));
    const h = Math.round(w * aspect(s));
    const lane = behavior === "bottom" ? "floor" : layer;
    const band = lane === "floor" ? FLOOR : lane === "far" ? FAR : NEAR;
    const n = lanes[lane].length;
    // Spread lanes vertically (golden-ratio steps) so creatures don't stack on one line.
    const t = (n * 0.618 + rand() * 0.25) % 1;
    const y = Math.round(H * (band[0] + (band[1] - band[0]) * t) - h / 2);
    const dir = rand() < 0.5 ? -1 : 1;
    let x: number;
    let dx: number;
    let duration: number;
    const pass = giant;
    if (pass) {
      x = dir < 0 ? W + 20 : -w - 20;
      dx = dir * (W + w + 40);
      duration = 50 + rand() * 30;
    } else if (behavior === "cruise") {
      dx = dir * Math.round(Math.min(W - w - 40, 110 + rand() * 90));
      x = Math.round(dir < 0 ? W - w - 20 - rand() * 20 : 20 + rand() * 20);
      duration = 22 + rand() * 16;
    } else if (behavior === "hover") {
      dx = dir * Math.round(18 + rand() * 26);
      x = Math.round(20 + rand() * (W - w - 80) + (dir < 0 ? 40 : 0));
      duration = 10 + rand() * 8;
    } else {
      dx = dir * Math.round(10 + rand() * 24);
      x = Math.round(16 + rand() * (W - w - 60) + (dir < 0 ? 30 : 0));
      duration = 16 + rand() * 12;
    }
    const actor: SeaActor = {
      id: `${role}:${s.no}`,
      no: s.no,
      art: s.art!,
      role,
      layer,
      behavior,
      w,
      h,
      x,
      y,
      dx,
      duration: Math.round(duration * 10) / 10,
      phase: Math.round(rand() * duration * 10) / 10,
      pass,
      count: s.school ? 3 : 1,
    };
    lanes[lane].push(actor);
    actors.push(actor);
  }
  // Far creatures render first (behind).
  actors.sort((a, b) => (a.layer === b.layer ? 0 : a.layer === "far" ? -1 : 1));
  const residents = actors.filter((a) => a.role !== "visitor").length;
  return { actors, residents, visitors: actors.length - residents, country: cast.country };
}

export function composeSea(input: SeaInput): SeaCast {
  return layoutSea(castSea(input), input);
}

/** Local day number (rotation changes at local midnight). */
export function seaDay(now = new Date()): number {
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
}

// ---------- dive country ----------

/** Extra place names divers type into a log, mapped to the country names used by the catalog. */
const PLACE_ALIASES: Record<string, string> = {
  한국: "대한민국",
  제주: "대한민국",
  서귀포: "대한민국",
  문섬: "대한민국",
  울릉: "대한민국",
  독도: "대한민국",
  동해: "대한민국",
  남해: "대한민국",
  부산: "대한민국",
  거제: "대한민국",
  통영: "대한민국",
  포항: "대한민국",
  속초: "대한민국",
  고성: "대한민국",
  강릉: "대한민국",
  양양: "대한민국",
  세부: "필리핀",
  보홀: "필리핀",
  아닐라오: "필리핀",
  말라파스쿠아: "필리핀",
  모알보알: "필리핀",
  두마게떼: "필리핀",
  코론: "필리핀",
  팔라완: "필리핀",
  오슬롭: "필리핀",
  사방: "필리핀",
  발리: "인도네시아",
  렘베: "인도네시아",
  라자암팟: "인도네시아",
  "라자 암팟": "인도네시아",
  코모도: "인도네시아",
  툴람벤: "인도네시아",
  길리: "인도네시아",
  롬복: "인도네시아",
  오키나와: "일본",
  이시가키: "일본",
  게라마: "일본",
  요나구니: "일본",
  시파단: "말레이시아",
  코타키나발루: "말레이시아",
  시밀란: "태국",
  꼬따오: "태국",
  푸켓: "태국",
  홍해: "이집트",
  다합: "이집트",
  후르가다: "이집트",
  하와이: "미국",
  괌: "미국",
  사이판: "미국",
  플로리다: "미국",
  코수멜: "멕시코",
  칸쿤: "멕시코",
  갈라파고스: "에콰도르",
  닝갈루: "호주",
  케언즈: "호주",
};

/** Find the country of a free-text log place ("세부 말라파스쿠아" → "필리핀"). */
export function countryOfPlace(
  label: string | null | undefined,
  countries: { nameKo: string; notableSites?: string[] }[],
): string | null {
  const text = (label ?? "").trim();
  if (!text) return null;
  const keys: [string, string][] = [];
  for (const c of countries) {
    keys.push([c.nameKo, c.nameKo]);
    for (const site of c.notableSites ?? []) keys.push([site, c.nameKo]);
  }
  for (const [k, v] of Object.entries(PLACE_ALIASES)) keys.push([k, v]);
  keys.sort((a, b) => b[0].length - a[0].length);
  let best: { at: number; country: string } | null = null;
  for (const [k, country] of keys) {
    if (k.length < 2) continue;
    const at = text.indexOf(k);
    if (at >= 0 && (!best || at < best.at)) best = { at, country };
  }
  return best?.country ?? null;
}
