/**
 * Pure state helpers for the import screen (LogImportScreen): turn parsed files into a review list,
 * flag dives that are already in the logbook, and fill missing places across same-day dives.
 */
import { diveFingerprint, toLogDraft, type LogDraft } from "./index.ts";
import type { ImportedDive } from "./types.ts";

export type ImportItem = {
  key: string;
  draft: LogDraft;
  /** Already in the logbook (same fingerprint, or same date + entry time). */
  duplicate: boolean;
  selected: boolean;
  region: string;
  point: string;
  fileName: string;
  /** Region was copied from this same-day dive and still follows it. */
  regionFrom?: string;
};

/** What the logbook already has, as far as matching goes. */
export type ExistingLog = { date: string; details: Record<string, unknown> };

export function existingKeys(logs: ExistingLog[]) {
  const fps = new Set<string>();
  const dateTimes = new Set<string>();
  for (const l of logs) {
    const imp = l.details.import as { fingerprint?: unknown } | undefined;
    if (imp && typeof imp.fingerprint === "string") fps.add(imp.fingerprint);
    const t = l.details.timeIn;
    if (typeof t === "string" && /^\d{1,2}:\d{2}$/.test(t)) dateTimes.add(`${l.date} ${t.padStart(5, "0")}`);
  }
  return { fps, dateTimes };
}

export function buildItems(files: { fileName: string; dives: ImportedDive[] }[], existing: ExistingLog[], importedAt?: string): ImportItem[] {
  const { fps, dateTimes } = existingKeys(existing);
  const seen = new Set<string>();
  const items: ImportItem[] = [];
  for (const f of files) {
    for (const dive of f.dives) {
      const key = diveFingerprint(dive);
      if (seen.has(key)) continue; // same dive in two files
      seen.add(key);
      const draft = toLogDraft(dive, { importedAt });
      const t = draft.body.details.timeIn;
      const duplicate = fps.has(key) || (typeof t === "string" && dateTimes.has(`${draft.body.dive_date} ${t}`));
      items.push({ key, draft, duplicate, selected: !duplicate, region: draft.body.region_label, point: draft.body.point_label, fileName: f.fileName });
    }
  }
  // Oldest first: the server numbers dives in save order, so this keeps #N in date order.
  return items.sort((a, b) => a.draft.dive.start.localeCompare(b.draft.dive.start));
}

/** Set a place on one dive; a region also fills the other dives of that day that still follow it. */
export function setPlace(items: ImportItem[], key: string, field: "region" | "point", value: string): ImportItem[] {
  const target = items.find((i) => i.key === key);
  if (!target) return items;
  const day = target.draft.body.dive_date;
  return items.map((i) => {
    if (i.key === key) return field === "region" ? { ...i, region: value, regionFrom: undefined } : { ...i, point: value };
    // A region fills same-day dives that are still blank and keeps them in step while typing
    // ("팔" → "팔라우"); once a dive's own region is edited it stops following.
    if (field === "region" && i.draft.body.dive_date === day && (i.regionFrom === key || (!i.regionFrom && !i.region.trim())))
      return { ...i, region: value, regionFrom: key };
    return i;
  });
}

export const isReady = (i: ImportItem) => i.region.trim().length > 0 && i.point.trim().length > 0;

export function summary(items: ImportItem[]) {
  const selected = items.filter((i) => i.selected);
  return { total: items.length, selected: selected.length, duplicates: items.filter((i) => i.duplicate).length, missing: selected.filter((i) => !isReady(i)).length };
}
