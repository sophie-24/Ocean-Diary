/**
 * Garmin FIT (Descent, and Suunto app "Export FIT") → ImportedDive[].
 * A minimal FIT decoder: reads definition/data records (incl. compressed-timestamp headers and
 * developer fields) and keeps only the messages a dive log needs. Field numbers from the FIT SDK profile.
 */
import { ImportError, type ImportedDive, type ImportedGas, type ParseResult, type ProfilePoint } from "./types.ts";

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z in unix seconds

// Global message numbers
const M = { fileId: 0, session: 18, lap: 19, record: 20, activity: 34, diveGas: 259, diveSummary: 268, tankUpdate: 319, tankSummary: 323 } as const;
const WANTED = new Set<number>(Object.values(M));

type Fields = Record<number, number | string | number[] | undefined>;
type Msg = { num: number; f: Fields };
type FieldDef = { num: number; size: number; base: number };
type Def = { num: number; little: boolean; fields: FieldDef[]; devSize: number };

const BASE_SIZE: Record<number, number> = { 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 1, 8: 4, 9: 8, 10: 1, 11: 2, 12: 4, 13: 1, 14: 8, 15: 8, 16: 8 };

function utf8(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    if (b === 0) break;
    if (b < 0x80) out += String.fromCharCode(b);
    else if (b < 0xe0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if (b < 0xf0) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else {
      const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      out += String.fromCodePoint(cp);
    }
  }
  return out;
}

function readValue(dv: DataView, off: number, base: number, little: boolean): number | undefined {
  switch (base & 0x1f) {
    case 0:
    case 2: {
      const v = dv.getUint8(off);
      return v === 0xff ? undefined : v;
    }
    case 1: {
      const v = dv.getInt8(off);
      return v === 0x7f ? undefined : v;
    }
    case 10: {
      const v = dv.getUint8(off);
      return v === 0 ? undefined : v;
    }
    case 13:
      return dv.getUint8(off);
    case 3: {
      const v = dv.getInt16(off, little);
      return v === 0x7fff ? undefined : v;
    }
    case 4: {
      const v = dv.getUint16(off, little);
      return v === 0xffff ? undefined : v;
    }
    case 11: {
      const v = dv.getUint16(off, little);
      return v === 0 ? undefined : v;
    }
    case 5: {
      const v = dv.getInt32(off, little);
      return v === 0x7fffffff ? undefined : v;
    }
    case 6: {
      const v = dv.getUint32(off, little);
      return v === 0xffffffff ? undefined : v;
    }
    case 12: {
      const v = dv.getUint32(off, little);
      return v === 0 ? undefined : v;
    }
    case 8: {
      const v = dv.getFloat32(off, little);
      return Number.isFinite(v) ? v : undefined;
    }
    case 9: {
      const v = dv.getFloat64(off, little);
      return Number.isFinite(v) ? v : undefined;
    }
    default: // 64-bit ints: not needed for dive logs
      return undefined;
  }
}

/** Decode the messages we care about. Exported for tests. */
export function decodeFit(buf: Uint8Array): Msg[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: Msg[] = [];
  let pos = 0;
  while (pos + 12 <= buf.length) {
    const headerSize = buf[pos];
    const dataSize = dv.getUint32(pos + 4, true);
    const sig = String.fromCharCode(buf[pos + 8], buf[pos + 9], buf[pos + 10], buf[pos + 11]);
    if (sig !== ".FIT" || headerSize < 12) {
      if (pos === 0) throw new ImportError("FIT 파일이 아니에요");
      break;
    }
    const end = Math.min(buf.length, pos + headerSize + dataSize);
    let p = pos + headerSize;
    const defs: (Def | undefined)[] = [];
    let lastTs = 0;
    while (p < end) {
      const h = buf[p++];
      if (h & 0x80) {
        // compressed timestamp data record
        const local = (h >> 5) & 0x03;
        const offset = h & 0x1f;
        const def = defs[local];
        if (!def) throw new ImportError("FIT 파일이 손상됐어요 (정의 없음)");
        lastTs = lastTs + ((offset - (lastTs & 0x1f)) & 0x1f);
        p = readData(dv, buf, p, def, out, lastTs).p;
        continue;
      }
      const local = h & 0x0f;
      if (h & 0x40) {
        const little = buf[p + 1] === 0;
        const num = dv.getUint16(p + 2, little);
        const nf = buf[p + 4];
        p += 5;
        const fields: FieldDef[] = [];
        for (let i = 0; i < nf; i++, p += 3) fields.push({ num: buf[p], size: buf[p + 1], base: buf[p + 2] });
        let devSize = 0;
        if (h & 0x20) {
          const nd = buf[p++];
          for (let i = 0; i < nd; i++, p += 3) devSize += buf[p + 1];
        }
        defs[local] = { num, little, fields, devSize };
      } else {
        const def = defs[local];
        if (!def) throw new ImportError("FIT 파일이 손상됐어요 (정의 없음)");
        const r = readData(dv, buf, p, def, out);
        p = r.p;
        if (r.ts !== undefined) lastTs = r.ts;
      }
    }
    pos = end + 2; // skip file CRC
  }
  return out;
}

function readData(dv: DataView, buf: Uint8Array, p: number, def: Def, out: Msg[], compressedTs?: number): { p: number; ts?: number } {
  const keep = WANTED.has(def.num);
  const f: Fields = {};
  let ts: number | undefined;
  for (const fd of def.fields) {
    if (fd.num === 253 && fd.size === 4) ts = readValue(dv, p, fd.base, def.little);
    if (keep) {
      const base = fd.base & 0x1f;
      if (base === 7) f[fd.num] = utf8(buf.subarray(p, p + fd.size));
      else {
        const bs = BASE_SIZE[base] ?? 1;
        if (fd.size === bs) f[fd.num] = readValue(dv, p, fd.base, def.little);
        else if (fd.size % bs === 0) {
          const arr: number[] = [];
          for (let o = 0; o < fd.size; o += bs) {
            const v = readValue(dv, p + o, fd.base, def.little);
            if (v !== undefined) arr.push(v);
          }
          f[fd.num] = arr;
        }
      }
    }
    p += fd.size;
  }
  p += def.devSize;
  if (keep) {
    if (compressedTs !== undefined && f[253] === undefined) f[253] = compressedTs;
    out.push({ num: def.num, f });
  }
  return { p, ts };
}

const n = (v: Fields[number]) => (typeof v === "number" ? v : undefined);
const scaled = (v: Fields[number], s: number) => (typeof v === "number" ? Math.round((v / s) * 10) / 10 : undefined);

/** FIT timestamp (UTC seconds since 1989-12-31) + offset → local "YYYY-MM-DDTHH:MM:SS". */
function localIso(fitTs: number, offsetSec: number): string {
  const d = new Date((fitTs + FIT_EPOCH + offsetSec) * 1000);
  return d.toISOString().slice(0, 19);
}

export type FitOptions = {
  /** Used only when the file has no activity.local_timestamp: minutes east of UTC (e.g. KST = 540). */
  fallbackUtcOffsetMin?: number;
};

export function parseFit(buf: Uint8Array, opts: FitOptions = {}): ParseResult {
  const msgs = decodeFit(buf);
  const warnings: string[] = [];
  const of = (num: number) => msgs.filter((m) => m.num === num);

  const fileId = of(M.fileId)[0];
  const activity = of(M.activity)[0];
  let offsetSec = (opts.fallbackUtcOffsetMin ?? 0) * 60;
  const lt = n(activity?.f[5]);
  const ts = n(activity?.f[253]);
  if (lt !== undefined && ts !== undefined) offsetSec = lt - ts;
  else warnings.push("파일에 현지 시각 정보가 없어 휴대폰 시간대로 계산했어요.");

  const records = of(M.record).filter((r) => typeof r.f[253] === "number");
  const gases: ImportedGas[] = of(M.diveGas)
    .filter((g) => n(g.f[2]) !== 0) // status 0 = disabled
    .map((g) => ({ o2: n(g.f[1]) ?? 21, he: n(g.f[0]) ?? 0 }));
  const tank = of(M.tankSummary)[0];
  const tankUpdates = of(M.tankUpdate);
  const summaries = of(M.diveSummary);
  const sessions = of(M.session);
  if (!sessions.length) throw new ImportError("FIT 파일에 활동(세션)이 없어요");

  const product = n(fileId?.f[2]);
  const manufacturer = n(fileId?.f[1]);
  const computer = {
    model: (typeof fileId?.f[8] === "string" && fileId.f[8]) || (manufacturer === 1 ? `Garmin${product ? ` #${product}` : ""}` : manufacturer === 23 ? "Suunto" : undefined),
    serial: n(fileId?.f[3]) !== undefined ? String(fileId!.f[3]) : undefined,
  };

  const dives: ImportedDive[] = [];
  sessions.forEach((s, si) => {
    const sport = n(s.f[5]);
    const sub = n(s.f[6]);
    const isDive = sport === 53 || sport === 82 || (sub !== undefined && [53, 54, 55, 56, 57, 63, 121].includes(sub));
    if (!isDive) {
      warnings.push("다이빙이 아닌 활동은 건너뛰었어요.");
      return;
    }
    const startTs = n(s.f[2]) ?? n(s.f[253]);
    if (startTs === undefined) return;
    const elapsed = scaled(s.f[7], 1000);
    const endTs = elapsed !== undefined ? startTs + elapsed : Infinity;
    const recs = records.filter((r) => (r.f[253] as number) >= startTs && (r.f[253] as number) <= endTs);
    const profile: ProfilePoint[] = [];
    let minTemp: number | undefined;
    for (const r of recs) {
      const d = scaled(r.f[92], 1000);
      const temp = n(r.f[13]);
      if (temp !== undefined) minTemp = minTemp === undefined ? temp : Math.min(minTemp, temp);
      if (d !== undefined) profile.push(temp === undefined ? { t: (r.f[253] as number) - startTs, d } : { t: (r.f[253] as number) - startTs, d, temp });
    }
    const sum = summaries.find((x) => n(x.f[0]) === M.session && (n(x.f[1]) ?? 0) === si) ?? summaries.find((x) => n(x.f[0]) === M.session);
    const lapSums = summaries.filter((x) => n(x.f[0]) === M.lap);
    const mode = sub === 56 || sub === 57 || sub === 121 ? "free" : sport === 82 ? "snorkel" : "scuba";
    const pressures = tankUpdates.map((t) => scaled(t.f[1], 100)).filter((v): v is number => v !== undefined);
    dives.push({
      format: "fit",
      start: localIso(startTs, offsetSec),
      mode,
      durationSec: elapsed !== undefined ? Math.round(elapsed) : profile.length ? profile[profile.length - 1].t : undefined,
      maxDepthM: scaled(sum?.f[3], 1000) ?? (profile.length ? Math.max(...profile.map((p) => p.d)) : undefined),
      avgDepthM: scaled(sum?.f[2], 1000),
      waterTempC: minTemp,
      surfaceIntervalSec: n(sum?.f[4]),
      gases: mode === "scuba" ? gases : [],
      tankStartBar: tank ? Math.round(scaled(tank.f[1], 100) ?? 0) || undefined : pressures[0] !== undefined ? Math.round(pressures[0]) : undefined,
      tankEndBar: tank ? Math.round(scaled(tank.f[2], 100) ?? 0) || undefined : pressures.length ? Math.round(pressures[pressures.length - 1]) : undefined,
      diveNumber: n(sum?.f[10]),
      computer,
      diveCount: mode === "free" ? lapSums.length || undefined : undefined,
      profile,
    });
  });
  if (!dives.length) warnings.push("파일 안에서 다이브를 찾지 못했어요.");
  return { dives, warnings };
}
