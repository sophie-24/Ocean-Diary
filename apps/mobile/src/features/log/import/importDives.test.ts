/// <reference types="node" />
/**
 * Unit tests for dive-computer file import. Run from apps/mobile:
 *   npm run test:import
 * Fixtures: UDDF / Subsurface written by hand after the real exporters' shape; the FIT file was
 * generated with Garmin's official FIT SDK encoder (a Descent-style single-gas nitrox dive).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compactProfile, detectFormat, diveFingerprint, parseDiveFile, toLogDraft } from "./index.ts";
import { parseXml, textOf, child } from "./xml.ts";
import { buildItems, isReady, setPlace, summary } from "./plan.ts";

const enc = (s: string) => new TextEncoder().encode(s);

const UDDF = `<?xml version="1.0" encoding="utf-8"?>
<uddf xmlns="http://www.streit.cc/uddf/3.2/" version="3.2.1">
  <generator><name>Subsurface</name><version>6.0</version></generator>
  <diver>
    <owner id="owner"><equipment><divecomputer id="dc1"><name>Perdix</name><model>Shearwater Perdix 2</model><serialnumber>A1B2C3</serialnumber></divecomputer></equipment></owner>
    <buddy id="b1"><personal><firstname>지</firstname><lastname>민</lastname></personal></buddy>
  </diver>
  <divesite>
    <site id="s1"><name>Blue Corner</name><geography><location>Palau</location><latitude>7.13</latitude><longitude>134.22</longitude></geography></site>
  </divesite>
  <gasdefinitions><mix id="ean32"><name>EAN32</name><o2>0.32</o2><he>0.0</he></mix></gasdefinitions>
  <profiledata><repetitiongroup id="rg1">
    <dive id="d1">
      <informationbeforedive>
        <link ref="s1"/><link ref="b1"/>
        <datetime>2026-04-02T09:05:00</datetime>
        <divenumber>41</divenumber>
        <surfaceintervalbeforedive><passedtime>4200</passedtime></surfaceintervalbeforedive>
        <airtemperature>302.15</airtemperature>
      </informationbeforedive>
      <tankdata><link ref="ean32"/><tankpressurebegin>20000000</tankpressurebegin><tankpressureend>5500000</tankpressureend></tankdata>
      <samples>
        <waypoint><divetime>0</divetime><depth>0</depth><temperature>301.15</temperature><switchmix ref="ean32"/></waypoint>
        <waypoint><divetime>60</divetime><depth>12.5</depth></waypoint>
        <waypoint><divetime>600</divetime><depth>24.8</depth><temperature>299.15</temperature></waypoint>
        <waypoint><divetime>2700</divetime><depth>5.0</depth></waypoint>
        <waypoint><divetime>2940</divetime><depth>0</depth></waypoint>
      </samples>
      <informationafterdive>
        <greatestdepth>24.8</greatestdepth><averagedepth>14.2</averagedepth><diveduration>2940</diveduration>
        <lowesttemperature>299.15</lowesttemperature><visibility>25</visibility>
        <notes><para>만타 &amp; 상어 &lt;3</para></notes>
      </informationafterdive>
    </dive>
  </repetitiongroup></profiledata>
</uddf>`;

const SSRF = `<divelog program='subsurface' version='3'>
<settings><divecomputerid model='Suunto EON Steel' deviceid='9f00aa' serial='1234'/></settings>
<divesites>
<site uuid='4d5b2f1a' name='문섬 새끼섬' gps='33.226 126.567'><geo cat='2' origin='0' value='대한민국'/></site>
</divesites>
<dives>
<trip date='2026-06-07' time='08:00:00' location='제주'>
<dive number='12' divesiteid='4d5b2f1a' date='2026-06-07' time='19:40:00' duration='46:30 min'>
  <buddy>민수</buddy>
  <notes>나이트 다이빙, 문어</notes>
  <cylinder size='11.1 l' workpressure='207.0 bar' description='AL80' start='200.0 bar' end='70.0 bar'/>
  <divecomputer model='Suunto EON Steel' deviceid='9f00aa'>
  <depth max='21.3 m' mean='12.7 m'/>
  <temperature water='19.0 C' air='23.0 C'/>
  <surfacetime>1:30:00 min</surfacetime>
  <sample time='0:00 min' depth='0.0 m' temp='21.0 C'/>
  <sample time='5:00 min' depth='18.0 m' temp='19.0 C'/>
  <sample time='20:00 min' depth='21.3 m'/>
  <sample time='46:30 min' depth='0.0 m'/>
  </divecomputer>
</dive>
</trip>
</dives>
</divelog>`;

test("xml reader handles entities, CDATA, comments, prefixes", () => {
  const r = parseXml(`<?xml version="1.0"?><!-- c --><a:root x='1 &amp; 2'><b><![CDATA[<raw>]]></b><c>&#xAC00;&#44032;</c></a:root>`);
  const root = child(r, "root")!;
  assert.equal(root.attrs.x, "1 & 2");
  assert.equal(textOf(child(root, "b")), "<raw>");
  assert.equal(textOf(child(root, "c")), "가가");
});

test("detects formats by content", () => {
  assert.equal(detectFormat("a.xml", enc(UDDF)), "uddf");
  assert.equal(detectFormat("a.xml", enc(SSRF)), "subsurface");
  assert.equal(detectFormat("a.txt", enc("hello")), null);
  assert.throws(() => parseDiveFile("a.txt", enc("hello")), /지원하지 않는/);
});

test("UDDF: SI units, links, gas, notes", () => {
  const { dives, format } = parseDiveFile("export.uddf", enc(UDDF));
  assert.equal(format, "uddf");
  assert.equal(dives.length, 1);
  const d = dives[0];
  assert.equal(d.start, "2026-04-02T09:05:00");
  assert.equal(d.maxDepthM, 24.8);
  assert.equal(d.avgDepthM, 14.2);
  assert.equal(d.durationSec, 2940);
  assert.equal(d.waterTempC, 26);
  assert.equal(d.airTempC, 29);
  assert.equal(d.tankStartBar, 200);
  assert.equal(d.tankEndBar, 55);
  assert.deepEqual(d.gases, [{ o2: 32, he: 0 }]);
  assert.equal(d.siteName, "Blue Corner");
  assert.equal(d.siteLocation, "Palau");
  assert.equal(d.buddy, "지 민");
  assert.equal(d.notes, "만타 & 상어 <3");
  assert.equal(d.computer?.model, "Shearwater Perdix 2");
  assert.equal(d.profile.length, 5);

  const draft = toLogDraft(d);
  assert.deepEqual(draft.missing, []);
  assert.equal(draft.body.kind, "scuba");
  assert.equal(draft.body.dive_date, "2026-04-02");
  assert.equal(draft.body.region_label, "Palau");
  assert.equal(draft.body.point_label, "Blue Corner");
  const det = draft.body.details;
  assert.equal(det.timeIn, "09:05");
  assert.equal(det.timeOut, "09:54");
  assert.equal(det.bottom, "49");
  assert.equal(det.maxDepth, "24.8");
  assert.equal(det.o2, "32");
  assert.deepEqual(det.gas, ["나이트록스"]);
  assert.equal(det.interval, "1:10");
  assert.equal(det.dayNight, "day");
  // never store coordinates
  assert.ok(!/latitude|longitude|"lat"|"lng"/.test(JSON.stringify(draft.body)));
});

test("Subsurface: unit strings, trip-nested dives, night dive", () => {
  const { dives } = parseDiveFile("log.ssrf", enc(SSRF));
  assert.equal(dives.length, 1);
  const d = dives[0];
  assert.equal(d.start, "2026-06-07T19:40:00");
  assert.equal(d.durationSec, 2790);
  assert.equal(d.maxDepthM, 21.3);
  assert.equal(d.avgDepthM, 12.7);
  assert.equal(d.waterTempC, 19);
  assert.equal(d.surfaceIntervalSec, 5400);
  assert.equal(d.tankStartBar, 200);
  assert.equal(d.tankEndBar, 70);
  assert.deepEqual(d.gases, [{ o2: 21, he: 0 }]);
  assert.equal(d.siteName, "문섬 새끼섬");
  assert.equal(d.siteLocation, "대한민국");
  const draft = toLogDraft(d);
  assert.equal(draft.body.details.dayNight, "night");
  assert.deepEqual(draft.body.details.gas, ["공기"]);
  assert.equal(draft.body.details.o2, undefined);
});

test("FIT (Garmin SDK encoded): local time from activity, dive summary, tank, gases", () => {
  const bytes = new Uint8Array(readFileSync(new URL("./__fixtures__/descent-nitrox.fit", import.meta.url)));
  const { dives, format, warnings } = parseDiveFile("dive.fit", bytes);
  assert.equal(format, "fit");
  assert.deepEqual(warnings, []);
  assert.equal(dives.length, 1);
  const d = dives[0];
  assert.equal(d.start, "2026-03-14T09:12:00"); // 00:12Z + 9h (local_timestamp)
  assert.equal(d.mode, "scuba");
  assert.equal(d.durationSec, 2880);
  assert.equal(d.maxDepthM, 28.4);
  assert.equal(d.avgDepthM, 16.3);
  assert.equal(d.surfaceIntervalSec, 5400);
  assert.equal(d.diveNumber, 87);
  assert.equal(d.tankStartBar, 205);
  assert.equal(d.tankEndBar, 62);
  assert.deepEqual(d.gases, [{ o2: 32, he: 0 }]); // disabled 50% gas dropped
  assert.equal(d.waterTempC, 24);
  assert.equal(d.computer?.model, "Descent Mk3");
  assert.equal(d.profile.length, 1441);
  const draft = toLogDraft(d);
  assert.deepEqual(draft.missing, ["region", "point"]); // FIT has no site names
  assert.equal(draft.body.details.timeIn, "09:12");
  assert.equal(draft.body.details.timeOut, "10:00");
});

test("FIT: rejects non-FIT bytes", () => {
  assert.throws(() => parseDiveFile("x.fit", new Uint8Array(20)), /FIT/);
});

test("profile is compacted and the whole details stay under the server's 8 KB cap", () => {
  const bytes = new Uint8Array(readFileSync(new URL("./__fixtures__/descent-nitrox.fit", import.meta.url)));
  const dive = parseDiveFile("dive.fit", bytes).dives[0];
  const draft = toLogDraft(dive);
  const p = draft.body.details.profile as { step: number; dm: number[] };
  assert.ok(p.dm.length <= 120);
  // deepest sample survives downsampling (decimetres)
  assert.equal(Math.max(...p.dm), Math.round(Math.max(...dive.profile.map((x) => x.d)) * 10));
  assert.ok(new TextEncoder().encode(JSON.stringify(draft.body.details)).length < 8000);
  assert.equal(compactProfile([{ t: 0, d: 0 }]), undefined);
});

test("fingerprint matches the same dive across formats (minute resolution)", () => {
  assert.equal(diveFingerprint({ start: "2026-03-14T09:12:00" }), diveFingerprint({ start: "2026-03-14T09:12:41" }));
  assert.equal(diveFingerprint({ start: "2026-03-14T09:12:00" }), "dc-202603140912");
});

/** Hand-built FIT exercising decoder edge cases the SDK encoder never writes:
 *  big-endian definitions, developer fields, compressed-timestamp headers, no activity message. */
function buildEdgeFit(): Uint8Array {
  const b: number[] = [];
  const u16 = (v: number, be = false) => (be ? b.push((v >> 8) & 255, v & 255) : b.push(v & 255, (v >> 8) & 255));
  const u32 = (v: number, be = false) => {
    const x = [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    b.push(...(be ? x.reverse() : x));
  };
  const START = 1_100_000_000; // FIT seconds
  // file_id, local 0
  b.push(0x40, 0, 0); u16(0); b.push(2, 0, 1, 0, 1, 2, 0x84);
  b.push(0x00, 4); u16(23); // type=activity, manufacturer=suunto
  // record with timestamp, local 2
  b.push(0x42, 0, 0); u16(20); b.push(2, 253, 4, 0x86, 92, 4, 0x86);
  b.push(0x02); u32(START); u32(0);
  // record without timestamp (for compressed headers), local 3
  b.push(0x43, 0, 0); u16(20); b.push(1, 92, 4, 0x86);
  for (const [dt, depth] of [[10, 5000], [20, 12300], [40, 3000], [60, 0]]) {
    b.push(0x80 | (3 << 5) | ((START + dt) & 0x1f)); u32(depth);
  }
  // dive_summary for two laps + session, local 0 redefined
  b.push(0x40, 0, 0); u16(268); b.push(3, 0, 2, 0x84, 1, 2, 0x84, 3, 4, 0x86);
  for (const [ref, idx, max] of [[19, 0, 12300], [19, 1, 9000], [18, 0, 12300]]) { b.push(0x00); u16(ref); u16(idx); u32(max); }
  // session: big-endian + one 2-byte developer field, local 1
  b.push(0x61, 0, 1); u16(18, true); b.push(5, 253, 4, 0x86, 2, 4, 0x86, 7, 4, 0x86, 5, 1, 0, 6, 1, 0, 1, 0, 2, 0);
  b.push(0x01); u32(START + 60, true); u32(START, true); u32(60000, true); b.push(53, 56, 0xaa, 0xbb);
  const data = b;
  const out: number[] = [14, 0x20];
  const push16 = (v: number) => out.push(v & 255, (v >> 8) & 255);
  push16(2132);
  out.push(data.length & 255, (data.length >> 8) & 255, 0, 0);
  out.push(...".FIT".split("").map((c) => c.charCodeAt(0)));
  push16(0);
  out.push(...data, 0, 0);
  return new Uint8Array(out);
}

test("FIT edge cases: big-endian, developer fields, compressed timestamps, apnea session", () => {
  const { dives, warnings } = parseDiveFile("apnea.fit", buildEdgeFit(), { fallbackUtcOffsetMin: 540 });
  assert.equal(warnings.length, 1); // no local_timestamp → used phone offset
  assert.equal(dives.length, 1);
  const d = dives[0];
  assert.equal(d.mode, "free");
  assert.equal(d.durationSec, 60);
  assert.equal(d.maxDepthM, 12.3);
  assert.equal(d.diveCount, 2);
  assert.deepEqual(d.profile.map((p) => [p.t, p.d]), [[0, 0], [10, 5], [20, 12.3], [40, 3], [60, 0]]);
  assert.equal(d.computer?.model, "Suunto");
  // 1_100_000_000 + 631065600 = 2024-11-08T11:33:20Z → +9h
  assert.equal(d.start, "2024-11-08T20:33:20");
  const draft = toLogDraft(d);
  assert.equal(draft.body.kind, "free");
  assert.equal(draft.body.details.bestDepth, "12.3");
  assert.equal(draft.body.details.dives, "2");
});

test("plan: duplicates, oldest-first order, same-day region follows along", () => {
  const fit = parseDiveFile("dive.fit", new Uint8Array(readFileSync(new URL("./__fixtures__/descent-nitrox.fit", import.meta.url)))).dives;
  const uddf = parseDiveFile("a.uddf", enc(UDDF)).dives;
  const ssrf = parseDiveFile("b.ssrf", enc(SSRF)).dives;
  const second = { ...fit[0], start: "2026-03-14T11:30:00" }; // 2nd dive same day, no place either
  const existing = [
    { date: "2026-06-07", details: { timeIn: "19:40" } }, // typed by hand = SSRF dive
    { date: "2026-01-01", details: { import: { fingerprint: "dc-202604020905" } } }, // UDDF dive imported before
  ];
  let items = buildItems(
    [
      { fileName: "dive.fit", dives: [...fit, second] },
      { fileName: "a.uddf", dives: uddf },
      { fileName: "b.ssrf", dives: ssrf },
      { fileName: "again.fit", dives: fit }, // same dive twice → once
    ],
    existing,
  );
  assert.deepEqual(items.map((i) => i.draft.dive.start), ["2026-03-14T09:12:00", "2026-03-14T11:30:00", "2026-04-02T09:05:00", "2026-06-07T19:40:00"]);
  assert.deepEqual(items.map((i) => i.duplicate), [false, false, true, true]);
  assert.deepEqual(items.map((i) => i.selected), [true, true, false, false]);
  assert.deepEqual(summary(items), { total: 4, selected: 2, duplicates: 2, missing: 2 });

  const [a, b] = items;
  items = setPlace(items, a.key, "region", "팔");
  items = setPlace(items, a.key, "region", "팔라우");
  assert.equal(items[1].region, "팔라우"); // followed along
  items = setPlace(items, b.key, "region", "필리핀");
  items = setPlace(items, a.key, "region", "팔라우 코롤");
  assert.equal(items[1].region, "필리핀"); // typed separately → left alone
  assert.equal(items[2].region, "Palau"); // other day untouched
  items = setPlace(items, a.key, "point", "블루 코너");
  assert.equal(items[1].point, ""); // points never copy
  assert.ok(isReady(items[0]) && !isReady(items[1]));
});
