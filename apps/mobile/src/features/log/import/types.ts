/**
 * Dive-computer import: the common shape every file parser (UDDF, Subsurface XML, Garmin/Suunto FIT)
 * produces. Pure data, no React Native imports, so it runs under `node --test` too.
 * Design: docs/dive-computer-import.md
 */

export type ImportFormat = "uddf" | "subsurface" | "fit";

/** One profile point: seconds since the dive started, depth in metres, optional water temperature. */
export type ProfilePoint = { t: number; d: number; temp?: number };

export type ImportedGas = { o2: number; he: number };

export type ImportedDive = {
  format: ImportFormat;
  /** Local wall-clock start of the dive, "YYYY-MM-DDTHH:MM:SS" (no zone: dive logs are kept in local time). */
  start: string;
  /** "scuba" unless the file says freediving (FIT apnea) or snorkeling. */
  mode: "scuba" | "free" | "snorkel";
  durationSec?: number;
  maxDepthM?: number;
  avgDepthM?: number;
  /** Lowest water temperature seen (°C). */
  waterTempC?: number;
  airTempC?: number;
  surfaceIntervalSec?: number;
  gases: ImportedGas[];
  tankStartBar?: number;
  tankEndBar?: number;
  diveNumber?: number;
  /** Site name as the file stores it (e.g. "Blue Corner"). Coordinates are never kept. */
  siteName?: string;
  /** Wider place (country / region) when the file has one. */
  siteLocation?: string;
  buddy?: string;
  notes?: string;
  visibilityM?: number;
  computer?: { model?: string; serial?: string };
  /** Freediving sessions: number of dives in the session. */
  diveCount?: number;
  profile: ProfilePoint[];
};

export type ParseResult = { dives: ImportedDive[]; warnings: string[] };

export class ImportError extends Error {}
