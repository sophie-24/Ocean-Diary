/**
 * Dive-computer file import: detect the format, parse, and turn each dive into a dive-log draft
 * that matches what LogFormScreen saves (`details` keys, string values as the form keeps them).
 * Design: docs/dive-computer-import.md
 */
import { parseFit, type FitOptions } from "./fit.ts";
import { parseSubsurface } from "./subsurface.ts";
import { ImportError, type ImportFormat, type ImportedDive, type ParseResult, type ProfilePoint } from "./types.ts";
import { parseUddf } from "./uddf.ts";

export * from "./types.ts";

export function detectFormat(fileName: string, bytes: Uint8Array): ImportFormat | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (bytes.length >= 12 && String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === ".FIT") return "fit";
  if (ext === "fit") return "fit";
  const head = new TextDecoderLite().decode(bytes.subarray(0, 4096)).toLowerCase();
  if (head.includes("<uddf")) return "uddf";
  if (head.includes("<divelog")) return "subsurface";
  if (ext === "uddf" || ext === "udcf") return "uddf";
  if (ext === "ssrf") return "subsurface";
  return null;
}

/** Hermes may lack TextDecoder; UTF-8 decode by hand. */
class TextDecoderLite {
  decode(b: Uint8Array): string {
    let s = "";
    for (let i = 0; i < b.length; ) {
      const c = b[i++];
      if (c < 0x80) s += String.fromCharCode(c);
      else if (c < 0xe0) s += String.fromCharCode(((c & 0x1f) << 6) | (b[i++] & 0x3f));
      else if (c < 0xf0) s += String.fromCharCode(((c & 0x0f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f));
      else s += String.fromCodePoint(((c & 0x07) << 18) | ((b[i++] & 0x3f) << 12) | ((b[i++] & 0x3f) << 6) | (b[i++] & 0x3f));
    }
    return s;
  }
}

export const decodeUtf8 = (bytes: Uint8Array) => new TextDecoderLite().decode(bytes);

export function parseDiveFile(fileName: string, bytes: Uint8Array, opts: FitOptions = {}): ParseResult & { format: ImportFormat } {
  const format = detectFormat(fileName, bytes);
  if (!format) throw new ImportError("지원하지 않는 파일이에요. UDDF(.uddf), Subsurface(.ssrf/.xml), FIT(.fit) 파일을 올려 주세요.");
  if (format === "fit") return { format, ...parseFit(bytes, opts) };
  const text = decodeUtf8(bytes);
  return { format, ...(format === "uddf" ? parseUddf(text) : parseSubsurface(text)) };
}

// ---------- dive → log draft ----------

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (sec: number) => `${pad(Math.floor(sec / 3600) % 24)}:${pad(Math.floor(sec / 60) % 60)}`;
const num = (v: number | undefined, digits = 1) => (v === undefined || !Number.isFinite(v) ? undefined : String(Math.round(v * 10 ** digits) / 10 ** digits));

/** Stable id for "same dive": local start to the minute. Two dives never start in the same minute,
 *  and the same dive exported as UDDF and as FIT lands on the same key. */
export function diveFingerprint(d: Pick<ImportedDive, "start">): string {
  return `dc-${d.start.slice(0, 16).replace(/[^0-9]/g, "")}`;
}

/** Downsample to at most `max` points (always keeps the deepest point), depths in decimetres.
 *  Kept small on purpose: the server caps `details` at 8 KB. */
export function compactProfile(points: ProfilePoint[], max = 120): { step: number; dm: number[] } | undefined {
  if (points.length < 2) return undefined;
  const total = points[points.length - 1].t;
  if (total <= 0) return undefined;
  const step = Math.max(1, Math.ceil(total / (max - 1)));
  const dm: number[] = [];
  let j = 0;
  for (let t = 0; t <= total; t += step) {
    // deepest sample in [t, t+step)
    let best = 0;
    while (j < points.length && points[j].t < t + step) {
      best = Math.max(best, points[j].d);
      j++;
    }
    dm.push(Math.round(best * 10));
  }
  return { step, dm };
}

export type LogDraft = {
  fingerprint: string;
  /** Body for POST /v1/dive-logs (region/point may still be blank: the import screen asks for them). */
  body: {
    kind: "scuba" | "free" | "snorkel";
    dive_date: string;
    region_label: string;
    point_label: string;
    title: string | null;
    details: Record<string, unknown>;
  };
  missing: ("region" | "point")[];
  dive: ImportedDive;
};

export function gasLabel(gases: ImportedDive["gases"]): string | undefined {
  if (!gases.length) return undefined;
  if (gases.some((g) => g.he > 0)) return "트라이믹스";
  if (gases.some((g) => g.o2 > 22)) return "나이트록스";
  return "공기";
}

export function toLogDraft(d: ImportedDive, opts: { importedAt?: string } = {}): LogDraft {
  const date = d.start.slice(0, 10);
  const [h, m, s] = d.start.slice(11, 19).split(":").map(Number);
  const startSec = h * 3600 + m * 60 + (s || 0);
  const region = (d.siteLocation ?? "").trim().slice(0, 100);
  const point = (d.siteName ?? "").trim().slice(0, 100);
  const memo = (d.notes ?? "").trim().slice(0, 300);
  const source = {
    format: d.format,
    computer: d.computer?.model?.slice(0, 60),
    fingerprint: diveFingerprint(d),
    importedAt: opts.importedAt,
  };
  const profile = compactProfile(d.profile);
  const clean = (o: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)));

  let details: Record<string, unknown>;
  if (d.mode === "free") {
    details = clean({
      bestDepth: num(d.maxDepthM),
      dives: d.diveCount !== undefined ? String(d.diveCount) : undefined,
      waterTemp: num(d.waterTempC, 0),
      buddy: d.buddy,
      memo,
      import: clean(source),
      profile,
    });
  } else if (d.mode === "snorkel") {
    details = clean({ memo, import: clean(source) });
  } else {
    const gas = gasLabel(d.gases);
    const nitrox = d.gases.find((g) => g.o2 > 22 && g.he === 0);
    const endSec = d.durationSec !== undefined ? startSec + d.durationSec : undefined;
    details = clean({
      timeIn: hhmm(startSec),
      timeOut: endSec !== undefined ? hhmm(endSec) : undefined,
      bottom: d.durationSec !== undefined ? String(Math.round(d.durationSec / 60)) : undefined,
      maxDepth: num(d.maxDepthM),
      avgDepth: num(d.avgDepthM),
      waterTemp: num(d.waterTempC, 0),
      surfTemp: num(d.airTempC, 0),
      vis: num(d.visibilityM, 0),
      barIn: d.tankStartBar !== undefined ? String(d.tankStartBar) : undefined,
      barOut: d.tankEndBar !== undefined ? String(d.tankEndBar) : undefined,
      interval: d.surfaceIntervalSec !== undefined && d.surfaceIntervalSec < 86400 ? `${Math.floor(d.surfaceIntervalSec / 3600)}:${pad(Math.floor(d.surfaceIntervalSec / 60) % 60)}` : undefined,
      o2: nitrox ? String(nitrox.o2) : undefined,
      gas: gas ? [gas] : undefined,
      gear: ["컴퓨터"],
      dayNight: h >= 18 || h < 5 ? "night" : "day",
      buddy: d.buddy,
      memo,
      import: clean(source),
      profile,
    });
  }
  const missing: LogDraft["missing"] = [];
  if (!region) missing.push("region");
  if (!point) missing.push("point");
  return {
    fingerprint: source.fingerprint,
    body: { kind: d.mode, dive_date: date, region_label: region, point_label: point, title: memo.slice(0, 24) || null, details },
    missing,
    dive: d,
  };
}

export { ImportError };
