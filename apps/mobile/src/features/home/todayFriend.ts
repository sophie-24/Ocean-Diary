/**
 * 오늘의 바다 친구 picker. Pure (no React / app imports) so `npm run test:home` can run it in Node.
 *
 * - Changes at local midnight (day = local days since epoch, same as the home sea).
 * - Random but stable for the day: seeded by day (+ optional per-user salt), not catalog order,
 *   so consecutive days don't walk through neighbours of the same family.
 * - No repeat until every candidate has had a day (at least NO_REPEAT_DAYS in practice), and never
 *   the same group as yesterday when another is possible.
 * - Daily theme rotates: 제철(this month is in its season) → 지난 다이빙 나라 → 아무나.
 *   A theme with no candidates falls back to the next one.
 * - Only illustrated species the diver hasn't met; if they've met them all, any illustrated species.
 */

export type FriendCandidate = {
  no: string;
  group: string;
  art: string | null;
  /** Countries where divers commonly meet it. */
  regions: readonly string[];
  /** facts.season text, e.g. "따뜻한 계절(5–10월)에 활발해요." */
  season?: string;
};

export type FriendReason =
  | { kind: "season"; month: number }
  | { kind: "near"; country: string }
  | { kind: "any" }
  | { kind: "again" };

export type TodayFriend = { no: string; reason: FriendReason };

/** Days a pick stays out of rotation. */
export const NO_REPEAT_DAYS = 7;
/** Replay chain start: 2026-12-01 (local day 20788); restarts every CHAIN_DAYS. */
const CHAIN_EPOCH = 20_788;
const CHAIN_DAYS = 364;

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed: string) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Local calendar day number (changes at the diver's midnight). */
export function friendDay(now = new Date()): number {
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
}

/** Month (1–12) of a friendDay number. */
export const monthOfDay = (day: number) => new Date(day * 86_400_000).getUTCMonth() + 1;

/**
 * Months named in a season text: ranges like "5–10월", "11–4월"(wraps), "12–2월", and single "8월".
 * Plain "연중" gives no months: year-round species aren't a seasonal highlight.
 */
export function seasonMonths(text: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!text) return out;
  const ok = (m: number) => m >= 1 && m <= 12;
  const rest = text.replace(/(\d{1,2})\s*[–~\-]\s*(\d{1,2})\s*월/g, (_, a: string, b: string) => {
    const from = Number(a);
    const to = Number(b);
    if (ok(from) && ok(to)) for (let m = from, i = 0; i < 12; m = (m % 12) + 1, i++) {
      out.add(m);
      if (m === to) break;
    }
    return " ";
  });
  for (const m of rest.matchAll(/(\d{1,2})\s*월/g)) if (ok(Number(m[1]))) out.add(Number(m[1]));
  return out;
}

type Theme = "season" | "near" | "any";
const THEMES: Theme[] = ["season", "near", "any"];

function pickOne(
  day: number,
  pool: FriendCandidate[],
  exclude: ReadonlySet<string>,
  prevGroup: string | null,
  country: string | null,
  salt: string,
  months: ReadonlyMap<string, Set<number>>,
): TodayFriend | null {
  const open = pool.filter((s) => !exclude.has(s.no));
  const list = open.length ? open : pool;
  if (!list.length) return null;
  const rand = seeded(`friend:${salt}:${day}`);
  const month = monthOfDay(day);
  const start = ((day % THEMES.length) + THEMES.length) % THEMES.length;
  for (let i = 0; i < THEMES.length; i++) {
    const theme = THEMES[(start + i) % THEMES.length];
    const fits =
      theme === "season" ? list.filter((s) => months.get(s.no)?.has(month))
      : theme === "near" ? (country ? list.filter((s) => s.regions.includes(country)) : [])
      : list;
    if (!fits.length) continue;
    const varied = prevGroup ? fits.filter((s) => s.group !== prevGroup) : fits;
    const from = varied.length ? varied : fits;
    const s = from[Math.floor(rand() * from.length)];
    const reason: FriendReason =
      theme === "season" ? { kind: "season", month } : theme === "near" ? { kind: "near", country: country! } : { kind: "any" };
    return { no: s.no, reason };
  }
  return null;
}

export function pickTodayFriend({
  catalog,
  collected,
  day,
  country = null,
  salt = "",
}: {
  catalog: readonly FriendCandidate[];
  collected: ReadonlySet<string>;
  day: number;
  /** Country of the latest dive (catalog's Korean country names). */
  country?: string | null;
  /** Per-user salt so divers don't all see the same friend. */
  salt?: string;
}): TodayFriend | null {
  const drawn = catalog.filter((s) => s.art);
  const unmet = drawn.filter((s) => !collected.has(s.no));
  const pool = unmet.length ? unmet : drawn;
  if (!pool.length) return null;
  const months = new Map(pool.map((s) => [s.no, seasonMonths(s.season)]));
  const groupOf = new Map(pool.map((s) => [s.no, s.group]));
  // Replay the days since this year's chain start so each day sees the same history. A species shown
  // once stays out until every candidate has had its day; the chain restarts every CHAIN_DAYS
  // (the only place a recent friend can come back early).
  const anchor = day < CHAIN_EPOCH ? day : day - ((day - CHAIN_EPOCH) % CHAIN_DAYS);
  const seen = new Set<string>();
  let prev: string | null = null;
  let pick: TodayFriend | null = null;
  for (let d = anchor; d <= day; d++) {
    if (pool.every((s) => seen.has(s.no))) seen.clear();
    pick = pickOne(d, pool, seen, prev ? groupOf.get(prev) ?? null : null, country, salt, months);
    if (pick) {
      seen.add(pick.no);
      prev = pick.no;
    }
  }
  if (pick && !unmet.length) return { no: pick.no, reason: { kind: "again" } };
  return pick;
}
