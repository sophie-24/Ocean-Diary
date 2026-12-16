/**
 * UDDF (Universal Dive Data Format, uddf.org) → ImportedDive[].
 * Exported by Subsurface, Suunto DM5, MacDive, Diving Log, DiveMate and many brand desktop tools.
 * UDDF uses SI units: depth m, time s, temperature K, pressure Pa, gas fractions 0..1.
 */
import { child, findAll, kids, numOf, parseXml, path, textOf, type XmlNode } from "./xml.ts";
import { ImportError, type ImportedDive, type ImportedGas, type ParseResult, type ProfilePoint } from "./types.ts";

const kToC = (k?: number) => (k === undefined ? undefined : k > 150 ? round1(k - 273.15) : round1(k)); // some tools write °C
const paToBar = (pa?: number) => (pa === undefined ? undefined : pa > 1000 ? Math.round(pa / 1e5) : Math.round(pa)); // some write bar
const round1 = (v: number) => Math.round(v * 10) / 10;

/** "2024-05-01T09:12:00", "2024-05-01T09:12", "2024-05-01T09:12:00+09:00" → local "YYYY-MM-DDTHH:MM:SS". */
export function normalizeLocal(dt: string): string | undefined {
  const m = dt.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
}

function oldStyleDate(before: XmlNode | undefined): string | undefined {
  // UDDF 2.x: <date><year/><month/><day/></date><time><hour/><minute/></time>
  const d = child(before, "date");
  if (!d) return undefined;
  const p = (n?: number) => String(n ?? 0).padStart(2, "0");
  const t = child(before, "time");
  return `${numOf(child(d, "year"))}-${p(numOf(child(d, "month")))}-${p(numOf(child(d, "day")))}T${p(numOf(child(t, "hour")))}:${p(numOf(child(t, "minute")))}:00`;
}

export function parseUddf(src: string): ParseResult {
  const root = parseXml(src);
  const uddf = child(root, "uddf");
  if (!uddf) throw new ImportError("UDDF 파일이 아니에요 (<uddf> 없음)");
  const warnings: string[] = [];

  // id → node, for <link ref="…"/>
  const byId = new Map<string, XmlNode>();
  const index = (n: XmlNode) => {
    if (n.attrs.id) byId.set(n.attrs.id, n);
    n.children.forEach(index);
  };
  index(uddf);

  const mixes = new Map<string, ImportedGas>();
  for (const mix of findAll(child(uddf, "gasdefinitions") ?? { name: "", attrs: {}, children: [], text: "" }, "mix")) {
    const o2 = numOf(child(mix, "o2")) ?? 0.21;
    const he = numOf(child(mix, "he")) ?? 0;
    mixes.set(mix.attrs.id, { o2: Math.round((o2 > 1 ? o2 / 100 : o2) * 100), he: Math.round((he > 1 ? he / 100 : he) * 100) });
  }

  const computers = findAll(child(uddf, "diver") ?? uddf, "divecomputer");
  const fallbackComputer = computers.length === 1 ? computers[0] : undefined;

  const dives: ImportedDive[] = [];
  for (const dive of findAll(child(uddf, "profiledata") ?? uddf, "dive")) {
    const before = child(dive, "informationbeforedive");
    const after = child(dive, "informationafterdive");
    const start = normalizeLocal(textOf(child(before, "datetime"))) ?? oldStyleDate(before);
    if (!start) {
      warnings.push(`날짜가 없는 다이브를 건너뛰었어요 (${dive.attrs.id ?? "?"})`);
      continue;
    }

    let siteName: string | undefined;
    let siteLocation: string | undefined;
    const buddies: string[] = [];
    let computerNode: XmlNode | undefined;
    for (const link of [...kids(before, "link"), ...kids(dive, "link")]) {
      const target = byId.get(link.attrs.ref);
      if (!target) continue;
      if (target.name === "site") {
        siteName = textOf(child(target, "name")) || undefined;
        const geo = child(target, "geography");
        siteLocation = textOf(child(geo, "location")) || textOf(path(geo, "address", "country")) || undefined;
      } else if (target.name === "buddy") {
        const p = child(target, "personal");
        const nm = [textOf(child(p, "firstname")), textOf(child(p, "lastname"))].filter(Boolean).join(" ");
        if (nm) buddies.push(nm);
      } else if (target.name === "divecomputer") computerNode = target;
    }
    computerNode ??= fallbackComputer;

    const gases: ImportedGas[] = [];
    let tankStartBar: number | undefined;
    let tankEndBar: number | undefined;
    for (const tank of kids(dive, "tankdata")) {
      const mix = mixes.get(child(tank, "link")?.attrs.ref ?? "");
      if (mix && !gases.some((g) => g.o2 === mix.o2 && g.he === mix.he)) gases.push(mix);
      tankStartBar ??= paToBar(numOf(child(tank, "tankpressurebegin")));
      tankEndBar ??= paToBar(numOf(child(tank, "tankpressureend")));
    }

    const profile: ProfilePoint[] = [];
    let minTemp: number | undefined;
    for (const wp of findAll(child(dive, "samples") ?? dive, "waypoint")) {
      const t = numOf(child(wp, "divetime"));
      const d = numOf(child(wp, "depth"));
      const temp = kToC(numOf(child(wp, "temperature")));
      if (temp !== undefined) minTemp = minTemp === undefined ? temp : Math.min(minTemp, temp);
      if (t !== undefined && d !== undefined) profile.push(temp === undefined ? { t, d } : { t, d, temp });
      const sw = child(wp, "switchmix");
      const mix = sw && mixes.get(sw.attrs.ref);
      if (mix && !gases.some((g) => g.o2 === mix.o2 && g.he === mix.he)) gases.push(mix);
      if (tankStartBar === undefined) tankStartBar = paToBar(numOf(child(wp, "tankpressure")));
    }
    const lastPressure = [...findAll(child(dive, "samples") ?? dive, "tankpressure")].pop();
    tankEndBar ??= paToBar(numOf(lastPressure));

    const maxFromProfile = profile.length ? Math.max(...profile.map((p) => p.d)) : undefined;
    const durFromProfile = profile.length ? profile[profile.length - 1].t : undefined;
    const si = child(before, "surfaceintervalbeforedive");
    const notes = textOf(child(after, "notes")) || textOf(child(dive, "notes")) || undefined;

    dives.push({
      format: "uddf",
      start,
      mode: "scuba",
      durationSec: numOf(child(after, "diveduration")) ?? durFromProfile,
      maxDepthM: numOf(child(after, "greatestdepth")) ?? maxFromProfile,
      avgDepthM: numOf(child(after, "averagedepth")),
      waterTempC: kToC(numOf(child(after, "lowesttemperature"))) ?? minTemp,
      airTempC: kToC(numOf(child(before, "airtemperature"))),
      surfaceIntervalSec: si && !child(si, "infinity") ? numOf(child(si, "passedtime")) : undefined,
      gases,
      tankStartBar,
      tankEndBar,
      diveNumber: numOf(child(before, "divenumber")),
      siteName,
      siteLocation,
      buddy: buddies.join(", ") || undefined,
      notes,
      visibilityM: numOf(child(after, "visibility")),
      computer: computerNode
        ? { model: textOf(child(computerNode, "model")) || textOf(child(computerNode, "name")) || undefined, serial: textOf(child(computerNode, "serialnumber")) || undefined }
        : undefined,
      profile,
    });
  }
  if (!dives.length) warnings.push("파일 안에서 다이브를 찾지 못했어요.");
  return { dives, warnings };
}
