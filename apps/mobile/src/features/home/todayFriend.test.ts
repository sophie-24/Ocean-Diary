/// <reference types="node" />
/** Run from apps/mobile: npm run test:home */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_REPEAT_DAYS, monthOfDay, pickTodayFriend, seasonMonths, type FriendCandidate } from "./todayFriend.ts";

type Raw = { no: string; group: string; art: string; art_key: string; regions?: string[] };
const raw = JSON.parse(readFileSync(new URL("../../../../../data/species/species-v3.json", import.meta.url), "utf8")) as { species: Raw[] };
const facts = JSON.parse(readFileSync(new URL("../../../../../data/species/species-facts-ko.json", import.meta.url), "utf8")) as {
  facts: Record<string, { season?: string }>;
};
const catalog: FriendCandidate[] = raw.species.map((s) => ({
  no: s.no,
  group: s.group,
  art: s.art === "Y" ? s.art_key : null,
  regions: s.regions ?? [],
  season: facts.facts[s.no]?.season,
}));
const DAY = 20_800; // 2026-12-14
const none = new Set<string>();

test("season text → months", () => {
  assert.deepEqual([...seasonMonths("따뜻한 계절(5–10월)에 활발해요.")].sort((a, b) => a - b), [5, 6, 7, 8, 9, 10]);
  assert.deepEqual([...seasonMonths("겨울(12–2월)")].sort((a, b) => a - b), [1, 2, 12]);
  assert.deepEqual([...seasonMonths("레비야히헤도는 11–5월, 코본은 2–4월")].sort((a, b) => a - b), [1, 2, 3, 4, 5, 11, 12]);
  assert.deepEqual([...seasonMonths("여름(8월)")], [8]);
  assert.equal(seasonMonths("연중 만날 수 있어요.").size, 0);
});

test("stable within a day", () => {
  const a = pickTodayFriend({ catalog, collected: none, day: DAY, salt: "u1" });
  const b = pickTodayFriend({ catalog, collected: none, day: DAY, salt: "u1" });
  assert.deepEqual(a, b);
});

test("changes every day, no repeat within a week, no same group two days running", () => {
  const picks = Array.from({ length: 60 }, (_, i) => pickTodayFriend({ catalog, collected: none, day: DAY + i, country: "필리핀" })!);
  const by = new Map(catalog.map((s) => [s.no, s]));
  for (let i = 1; i < picks.length; i++) {
    assert.notEqual(picks[i].no, picks[i - 1].no);
    assert.notEqual(by.get(picks[i].no)!.group, by.get(picks[i - 1].no)!.group, `day ${i}`);
    const week = picks.slice(Math.max(0, i - NO_REPEAT_DAYS + 1), i).map((p) => p.no);
    assert.ok(!week.includes(picks[i].no), `repeat on day ${i}`);
  }
  assert.ok(new Set(picks.map((p) => p.no)).size >= 50, "varied over two months");
  assert.ok(new Set(picks.map((p) => by.get(p.no)!.group)).size >= 5, "many groups");
});

test("only unmet illustrated species; themes fit", () => {
  const met = new Set(catalog.slice(0, 150).map((s) => s.no));
  for (let i = 0; i < 30; i++) {
    const p = pickTodayFriend({ catalog, collected: met, day: DAY + i, country: "필리핀" })!;
    const s = catalog.find((c) => c.no === p.no)!;
    assert.ok(s.art && !met.has(s.no));
    if (p.reason.kind === "season") assert.ok(seasonMonths(s.season).has(monthOfDay(DAY + i)));
    if (p.reason.kind === "near") assert.ok(s.regions.includes("필리핀"));
  }
});

test("everything met → still shows someone, marked again", () => {
  const all = new Set(catalog.map((s) => s.no));
  const p = pickTodayFriend({ catalog, collected: all, day: DAY });
  assert.equal(p?.reason.kind, "again");
});

test("different divers see different friends", () => {
  const seen = new Set(["a", "b", "c", "d", "e"].map((salt) => pickTodayFriend({ catalog, collected: none, day: DAY + 2, salt })!.no));
  assert.ok(seen.size >= 3);
});
