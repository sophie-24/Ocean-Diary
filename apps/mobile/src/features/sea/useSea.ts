import { useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COUNTRIES } from "../../data/countries";
import { SPECIES, SPECIES_BY_NO } from "../../data/species";
import { SPECIES_FACTS } from "../../data/facts";
import { SITES, type SiteEntry } from "../../data/sites";
import type { CollectionMark } from "../../api/queries";
import type { DiveLog } from "../log/logStore";
import { canSwim, composeSea, countryOfPlace, seaDay, type SeaCast } from "./composeSea";
import { SEA_STAGE } from "./SeaView";

/** Country of the most recent dive: the 명소's country, else read from the place text. */
export function lastDiveCountry(logs: DiveLog[] | undefined): string | null {
  const last = latestLog(logs);
  if (!last) return null;
  return last.siteCountry ?? countryOfPlace(`${last.region} ${last.point}`, COUNTRIES);
}

export function latestLog(logs: DiveLog[] | undefined): DiveLog | undefined {
  return logs?.filter((l) => !l.draft).sort((a, b) => b.date.localeCompare(a.date))[0];
}

/** Today's home sea. Recomputed when the collection, starter, dive country or day changes. */
export function useSeaCast({
  collection,
  starterNo,
  country,
}: {
  collection: ReadonlyMap<string, CollectionMark> | null | undefined;
  starterNo: string | null;
  country: string | null;
}): SeaCast {
  const day = seaDay();
  return useMemo(
    () => composeSea({ catalog: SPECIES, collection: collection ?? null, starterNo, country, day, stage: SEA_STAGE }),
    [collection, starterNo, country, day],
  );
}

/**
 * New residents since the diver last looked at the sea. Shown once: the known set is saved as soon as the
 * difference is computed. The very first look just records the set (no fanfare for the whole collection).
 */
export function useNewResidents(userId: string | null, collection: ReadonlyMap<string, CollectionMark> | undefined, enabled: boolean) {
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!enabled || !userId || !collection) return;
    const key = `mola:sea-known.v1:${userId}`;
    const now = [...collection.keys()].filter((no) => canSwim(SPECIES_BY_NO[no]));
    let cancelled = false;
    void (async () => {
      const raw = await AsyncStorage.getItem(key).catch(() => null);
      if (cancelled) return;
      const known = raw ? new Set<string>(JSON.parse(raw) as string[]) : null;
      const diff = known ? now.filter((no) => !known.has(no)) : [];
      if (!known || diff.length) await AsyncStorage.setItem(key, JSON.stringify(now)).catch(() => undefined);
      if (!cancelled && diff.length) setFresh(new Set(diff));
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, collection, enabled]);
  return { fresh, clear: () => setFresh(new Set()) };
}

/** One line on where to meet a species + the best matching 명소 for the "사이트 보기" link. */
export function whereToMeet(no: string): { line: string | null; site: SiteEntry | null } {
  const where = SPECIES_FACTS[no]?.where;
  const line = where ? shorten(where) : null;
  if (!where) return { line, site: null };
  let best: { site: SiteEntry; score: number } | null = null;
  for (const site of SITES) {
    const words = site.region.split(/[\s·]+/).filter((w) => w.length >= 2);
    const score = (words.some((w) => where.includes(w)) ? 2 : 0) + (where.includes(site.country) ? 1 : 0);
    if (score > 0 && (!best || score > best.score)) best = { site, score };
  }
  return { line, site: best?.site ?? null };
}

function shorten(text: string): string {
  const first = text.match(/^.*?[.요](?=\s|$)/)?.[0] ?? text;
  return first.length > 70 ? `${first.slice(0, 68).trimEnd()}…` : first;
}

export const fmtKoDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
};
