/**
 * Subsurface native XML (.ssrf / .xml, <divelog program='subsurface'>) → ImportedDive[].
 * Subsurface downloads from ~400 dive computers (libdivecomputer), so its export is the widest bridge.
 * Values carry units as text: "30.2 m", "27.0 C", "200.0 bar", "52:30 min", "32.0%".
 */
import { child, findAll, kids, parseXml, textOf, type XmlNode } from "./xml.ts";
import { ImportError, type ImportedDive, type ImportedGas, type ParseResult, type ProfilePoint } from "./types.ts";

const round1 = (v: number) => Math.round(v * 10) / 10;

/** "30.2 m" → 30.2, "99 ft" → 30.2 m */
export function depthM(v?: string): number | undefined {
  const m = v?.trim().match(/^(-?[\d.]+)\s*(m|ft)?/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  return round1(m[2] === "ft" ? n * 0.3048 : n);
}
/** "27.0 C" → 27, "80 F" → 26.7 */
export function tempC(v?: string): number | undefined {
  const m = v?.trim().match(/^(-?[\d.]+)\s*(C|F)?/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return undefined;
  return round1(m[2] === "F" ? ((n - 32) * 5) / 9 : n);
}
/** "200.0 bar" → 200, "3000 psi" → 207 */
export function pressureBar(v?: string): number | undefined {
  const m = v?.trim().match(/^([\d.]+)\s*(bar|psi)?/);
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(m[2] === "psi" ? n * 0.0689476 : n);
}
/** "52:30 min" / "1:05:00 min" / "45 min" → seconds */
export function durationSec(v?: string): number | undefined {
  const s = v?.trim().replace(/\s*min$/, "");
  if (!s) return undefined;
  const parts = s.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return undefined;
  if (parts.length === 1) return Math.round(parts[0] * 60);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}
const percent = (v?: string) => {
  const n = v ? Number(v.replace("%", "").trim()) : NaN;
  return Number.isFinite(n) ? Math.round(n) : undefined;
};

export function parseSubsurface(src: string): ParseResult {
  const root = parseXml(src);
  const log = child(root, "divelog");
  if (!log) throw new ImportError("Subsurface 로그 파일이 아니에요 (<divelog> 없음)");
  const warnings: string[] = [];

  const sites = new Map<string, { name?: string; location?: string }>();
  for (const s of findAll(child(log, "divesites") ?? log, "site")) {
    // <geo cat='2' value='Palau'/>: cat 2 = country, 3 = state, 5 = city…; take the first one.
    const geos = kids(s, "geo");
    const country = geos.find((g) => g.attrs.cat === "2")?.attrs.value ?? geos[0]?.attrs.value;
    sites.set(s.attrs.uuid?.trim(), { name: s.attrs.name || undefined, location: country || undefined });
  }

  const dives: ImportedDive[] = [];
  for (const dive of findAll(child(log, "dives") ?? log, "dive")) {
    const date = dive.attrs.date;
    if (!date) {
      warnings.push("날짜가 없는 다이브를 건너뛰었어요");
      continue;
    }
    const time = (dive.attrs.time ?? "00:00:00").padEnd(8, ":00").slice(0, 8);
    const site = sites.get(dive.attrs.divesiteid?.trim());
    // Older Subsurface files (version 2) keep the place as text on the dive: "Sund Rock, Hoodsport, WA, USA".
    const legacyPlace = textOf(child(dive, "location")).split(",").map((x) => x.trim()).filter(Boolean);
    const dc: XmlNode | undefined = child(dive, "divecomputer");

    const gases: ImportedGas[] = [];
    let tankStartBar: number | undefined;
    let tankEndBar: number | undefined;
    for (const cyl of kids(dive, "cylinder")) {
      const g = { o2: percent(cyl.attrs.o2) ?? 21, he: percent(cyl.attrs.he) ?? 0 };
      if (!gases.some((x) => x.o2 === g.o2 && x.he === g.he)) gases.push(g);
      tankStartBar ??= pressureBar(cyl.attrs.start);
      tankEndBar ??= pressureBar(cyl.attrs.end);
    }

    const profile: ProfilePoint[] = [];
    let minTemp: number | undefined;
    let firstP: number | undefined;
    let lastP: number | undefined;
    for (const s of kids(dc, "sample")) {
      const t = durationSec(s.attrs.time);
      const d = depthM(s.attrs.depth);
      const temp = tempC(s.attrs.temp);
      if (temp !== undefined) minTemp = minTemp === undefined ? temp : Math.min(minTemp, temp);
      const p = pressureBar(s.attrs.pressure);
      if (p !== undefined) {
        firstP ??= p;
        lastP = p;
      }
      if (t !== undefined && d !== undefined) profile.push(temp === undefined ? { t, d } : { t, d, temp });
    }

    const depth = child(dc, "depth") ?? child(dive, "depth");
    const temps = child(dc, "temperature") ?? child(dive, "temperature");
    const maxFromProfile = profile.length ? Math.max(...profile.map((p) => p.d)) : undefined;

    dives.push({
      format: "subsurface",
      start: `${date}T${time}`,
      mode: /freedive/i.test(dc?.attrs.dctype ?? "") ? "free" : "scuba",
      durationSec: durationSec(dive.attrs.duration) ?? durationSec(dc?.attrs.duration) ?? (profile.length ? profile[profile.length - 1].t : undefined),
      maxDepthM: depthM(depth?.attrs.max) ?? maxFromProfile,
      avgDepthM: depthM(depth?.attrs.mean),
      waterTempC: tempC(temps?.attrs.water) ?? minTemp,
      airTempC: tempC(temps?.attrs.air),
      surfaceIntervalSec: durationSec(textOf(child(dc, "surfacetime")) || dive.attrs.surfacetime) || undefined,
      gases,
      tankStartBar: tankStartBar ?? firstP,
      tankEndBar: tankEndBar ?? lastP,
      diveNumber: dive.attrs.number ? Number(dive.attrs.number) : undefined,
      siteName: site?.name ?? legacyPlace[0],
      siteLocation: site?.location ?? (legacyPlace.length > 1 ? legacyPlace[legacyPlace.length - 1] : undefined),
      buddy: textOf(child(dive, "buddy")) || undefined,
      notes: textOf(child(dive, "notes")) || undefined,
      visibilityM: undefined,
      computer: dc ? { model: dc.attrs.model || undefined, serial: dc.attrs.deviceid || undefined } : undefined,
      profile,
    });
  }
  if (!dives.length) warnings.push("파일 안에서 다이브를 찾지 못했어요.");
  return { dives, warnings };
}
