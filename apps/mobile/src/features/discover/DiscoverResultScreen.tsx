import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Critter } from "../../components/Critter";
import { CheckIcon, ChevronLeft, PinIcon, SearchIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { KeyboardAwareScrollView } from "../../components/ui/KeyboardAware";
import { isCritterKind } from "../../data/illustrations";
import { errorMessage } from "../../api/client";
import { discoverError, localDate, organismsOf, saveObservation, searchSpecies } from "../../api/discover";
import type { Organism } from "../../api/discover";
import { keys, useCollection, useDiveLogs } from "../../api/queries";
import type { ApiSpecies } from "../../api/types";
import { colors, fonts } from "../../theme/tokens";
import { discoverStore, matchLog, recentSaves, useDiscover } from "./discoverStore";
import type { SavedFriend } from "./discoverStore";
import { LogPickerSheet } from "./LogPickerSheet";
import { runPhoto } from "./photoRunner";
import { track } from "../../lib/analytics";

const BAND: Record<string, { label: string; w: number }> = {
  high: { label: "높음", w: 92 },
  medium: { label: "보통", w: 58 },
  low: { label: "낮음", w: 26 },
};

function SpeciesArt({ sp, w, h }: { sp: ApiSpecies; w: number; h: number }) {
  return sp.art_key && isCritterKind(sp.art_key) ? (
    <Critter kind={sp.art_key} width={w} height={h} />
  ) : (
    <Txt size={11} weight="bold" color={colors.ink3}>
      {sp.group_ko ?? "그림 준비 중"}
    </Txt>
  );
}

const MEDIA_H = 420;

/** Short name for an organism chip / box: its top species, else its group. */
function orgName(o: Organism | undefined): string {
  return o?.candidates[0]?.species.common_name_ko ?? o?.group_label ?? "이름 모를 친구";
}

/**
 * Numbered boxes over the photo (drawn with contentFit "contain", so every box is on screen),
 * one per animal the AI found. Tapping a box switches the sheet to that animal.
 */
function BoxOverlay({
  organisms,
  active,
  done,
  frame,
  img,
  onPick,
}: {
  organisms: Organism[];
  active: number;
  done: Record<number, unknown>;
  frame: { w: number; h: number };
  img: { w: number; h: number } | null;
  onPick: (i: number) => void;
}) {
  if (!img || img.w <= 0 || img.h <= 0) return null;
  const scale = Math.min(frame.w / img.w, frame.h / img.h);
  const dw = img.w * scale;
  const dh = img.h * scale;
  const ox = (frame.w - dw) / 2;
  const oy = (frame.h - dh) / 2;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {organisms.map((o, i) => {
        if (!o.box) return null;
        const [ymin, xmin, ymax, xmax] = o.box;
        const left = ox + (xmin / 1000) * dw;
        const top = oy + (ymin / 1000) * dh;
        const width = Math.max(24, ((xmax - xmin) / 1000) * dw);
        const height = Math.max(24, ((ymax - ymin) / 1000) * dh);
        const on = i === active;
        const finished = i in done;
        return (
          <Pressable
            key={o.position}
            accessibilityRole="button"
            accessibilityLabel={`${i + 1}번 친구, ${orgName(o)}${finished ? ", 확인함" : ""}`}
            onPress={() => onPick(i)}
            style={[
              styles.orgBox,
              { left, top, width, height, borderColor: on ? colors.sunny : "rgba(255,255,255,0.85)", borderWidth: on ? 3 : 1.5, opacity: finished && !on ? 0.45 : 1 },
            ]}
          >
            <View style={[styles.orgBadge, { backgroundColor: on ? colors.sunny : "rgba(9,25,56,0.7)" }]}>
              <Txt size={12} weight="black" color={on ? colors.navy : colors.white}>
                {finished ? "✓" : String(i + 1)}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * One photo's slide: its picture, the AI candidates and the confirm buttons. Every photo of a run
 * has its own slide, analysed in parallel in the background (photoRunner), so the diver swipes
 * through several sea friends instead of waiting for one photo at a time.
 */
function ResultPage({ id, width, height, active, total, onDone }: { id: string; width: number; height: number; active: boolean; total: number; onDone: () => void }) {
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { photos, work, logChoice } = useDiscover();
  const [picker, setPicker] = useState(false);
  const photo = photos.find((p) => p.id === id);
  const w = work[id];
  const pickedCandidate = w?.picked ?? 0;
  const manual = w?.manual ?? null;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Every animal the AI found; the sheet confirms one at a time, the boxes show where each is.
  const organisms = useMemo(() => (w ? organismsOf(w) : []), [w]);
  const multi = organisms.length > 1;
  const orgIndex = Math.min(w?.org ?? 0, Math.max(0, organisms.length - 1));
  const organism = organisms[orgIndex];
  const orgDone = useMemo(() => w?.orgDone ?? {}, [w]);
  const candidates = useMemo(() => organism?.candidates ?? [], [organism]);
  const hasBox = organisms.some((o) => !!o.box);
  const [img, setImg] = useState<{ w: number; h: number } | null>(photo?.width && photo?.height ? { w: photo.width, h: photo.height } : null);
  const { data: collection } = useCollection();
  const { data: logData } = useDiveLogs();
  const [searchOpen, setSearchOpen] = useState(candidates.length === 0);
  const [q, setQ] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = useQuery({ queryKey: ["species-search", q.trim()], queryFn: () => searchSpecies(q.trim()), enabled: q.trim().length >= 1 });
  const ready = !!w?.candidates;

  // Usually already analysed by the background queue; otherwise wait for (or retry) this photo.
  useEffect(() => {
    if (!w || ready || w.skipped || w.saved) return;
    let alive = true;
    setLoadError(null);
    runPhoto(id, qc).catch((e) => alive && setLoadError(discoverError(e) ?? errorMessage(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready, attempt]);

  // Admin timing: when the diver first looks at this slide, and when its result becomes visible.
  useEffect(() => {
    if (!active || !w) return;
    const now = Date.now();
    if (!w.seenAt) discoverStore.patchWork(id, { seenAt: now });
    if (ready && !w.shownAt) discoverStore.patchWork(id, { shownAt: now });
  }, [active, ready, id, w]);

  useEffect(() => {
    if (ready && !w?.manual) setSearchOpen(candidates.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, orgIndex]);

  const selectOrg = (i: number) => {
    if (i === orgIndex) return;
    discoverStore.patchWork(id, { org: i, picked: 0, manual: null });
    setQ("");
    setError(null);
  };

  const report = (outcome: "ai_top" | "ai_other" | "manual" | "unidentified" | "skipped") => {
    const cur = discoverStore.get().work[id];
    const now = Date.now();
    const seen = cur?.seenAt ?? now;
    const shown = cur?.shownAt ?? now;
    track("discover_result", {
      job: cur?.jobId ?? null,
      outcome,
      rank: outcome === "ai_top" || outcome === "ai_other" ? pickedCandidate + 1 : null,
      organism: organism?.position ?? null,
      organisms: organisms.length,
      wait_ms: Math.max(0, shown - seen),
      dwell_ms: Math.max(0, now - Math.max(seen, shown)),
      photos: total,
    });
  };

  const day = photo?.takenAt ? localDate(photo.takenAt) : null;
  const match = matchLog(photo, logData?.logs, logChoice);
  const log = match.log;
  const context = [day?.replace(/-/g, "."), log ? `${log.region} ${log.point}` : null, log ? `로그 ${log.label}에 연결` : "로그 연결 안 함"]
    .filter(Boolean)
    .join(", ");
  const chosen: ApiSpecies | null = manual ?? candidates[pickedCandidate]?.species ?? null;
  const met = (sp: ApiSpecies) => (sp.catalog_no ? collection?.get(sp.catalog_no) : undefined);

  /**
   * Close the current animal (saved or skipped). The sheet moves to the next open one; when every
   * animal of the photo is decided, the photo counts as saved (or skipped if none was recorded).
   */
  const finishOrg = (result: SavedFriend | "skipped") => {
    const cur = discoverStore.get().work[id];
    const done: Record<number, SavedFriend | "skipped"> = { ...(cur?.orgDone ?? {}), [orgIndex]: result };
    const after = organisms.map((_, i) => i).filter((i) => !(i in done));
    const nextOrg = after.find((i) => i > orgIndex) ?? after[0];
    if (nextOrg !== undefined) {
      discoverStore.patchWork(id, { orgDone: done, org: nextOrg, picked: 0, manual: null });
      setQ("");
      return;
    }
    const friends = Object.keys(done)
      .map(Number)
      .sort((a, b) => a - b)
      .map((k) => done[k])
      .filter((x): x is SavedFriend => x !== "skipped");
    discoverStore.patchWork(id, friends.length ? { orgDone: done, saved: friends[0], extra: friends.slice(1) } : { orgDone: done, skipped: true });
    onDone();
  };

  const skipOrg = () => {
    report("skipped");
    finishOrg("skipped");
  };

  const save = async (unidentified = false) => {
    if (!photo || !w?.mediaId || (!unidentified && !chosen)) return;
    setSaving(true);
    setError(null);
    try {
      const res = await saveObservation(
        {
          media_id: w.mediaId,
          species_id: unidentified ? null : chosen!.id,
          identification_job_id: !unidentified && !manual ? (w.jobId ?? null) : null,
          identified_by: unidentified ? "unidentified" : manual ? "user_selected" : "ai_confirmed",
          observed_at: photo.takenAt ?? new Date().toISOString(),
          region_label: log?.region ?? null,
          dive_log_id: log?.id ?? null,
        },
        // Each animal of a photo is its own observation, so each needs its own idempotency key.
        multi && organism ? `${w.saveKey}:o${organism.position}` : w.saveKey,
      );
      const friend: SavedFriend = { ...res, species: unidentified ? null : chosen };
      recentSaves.add({ observationId: res.observation.id, species: friend.species, photoUri: photo.uri, at: Date.now() });
      report(unidentified ? "unidentified" : manual ? "manual" : pickedCandidate === 0 ? "ai_top" : "ai_other");
      for (const k of [keys.collection, keys.summary, keys.logs, keys.places, ["observations"]]) void qc.invalidateQueries({ queryKey: k });
      if (multi) {
        finishOrg(friend);
        return;
      }
      discoverStore.patchWork(id, { saved: friend });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const top = candidates[0];

  const skip = () => {
    report("skipped");
    discoverStore.patchWork(id, { skipped: true });
    onDone();
  };

  if (!w || !photo) return <View style={{ width, height }} />;

  // Not analysed yet (or failed): the photo with a loading / retry card, so the diver can swipe on.
  if (!ready || w.saved || w.skipped) {
    const savedSp = w.saved?.species;
    return (
      <View style={[styles.root, { width, height }]}>
        <View style={styles.media}>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        </View>
        <View style={[styles.sheet, styles.center, { paddingBottom: 24 + insets.bottom }]}>
          {w.saved ? (
            <>
              <Txt size={28} weight="black" color={colors.oceanBlue}>
                ✓
              </Txt>
              <Txt size={19} weight="black" align="center">
                {savedSp
                  ? w.extra?.length
                    ? `${savedSp.common_name_ko} 외 ${w.extra.length}종을 기록했어요`
                    : `${savedSp.common_name_ko}(으)로 기록했어요`
                  : "사진만 기록했어요"}
              </Txt>
              <Txt size={13} color={colors.ink2} align="center">
                옆으로 넘겨 다른 사진도 확인해 보세요
              </Txt>
            </>
          ) : w.skipped ? (
            <Txt size={17} weight="black" align="center">
              이 사진은 건너뛰었어요
            </Txt>
          ) : loadError ? (
            <>
              <Txt size={19} weight="black" align="center">
                잠깐 문제가 생겼어요
              </Txt>
              <Txt size={13} color={colors.ink2} align="center">
                {loadError}
              </Txt>
              <View style={{ flexDirection: "row", gap: 10, alignSelf: "stretch", marginTop: 8 }}>
                <Pressable accessibilityRole="button" onPress={skip} style={[styles.noBtn, { flex: 1 }]}>
                  <Txt size={15} weight="bold">
                    건너뛰기
                  </Txt>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => setAttempt((a) => a + 1)} style={styles.yesBtn}>
                  <Txt size={15} weight="extraBold" color={colors.white}>
                    다시 시도
                  </Txt>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.oceanBlue} />
              <Txt size={17} weight="black" align="center">
                이 사진 속 친구를 찾고 있어요…
              </Txt>
              <Txt size={13} color={colors.ink2} align="center">
                여러 장을 동시에 살펴보고 있어요. 다른 사진을 먼저 확인해도 돼요.
              </Txt>
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { width, height }]}>
      {/* Photo preview */}
      <View style={styles.media}>
        {photo ? (
          <Image
            source={{ uri: photo.uri }}
            style={StyleSheet.absoluteFill}
            contentFit={hasBox ? "contain" : "cover"}
            onLoad={(e) => setImg({ w: e.source.width, h: e.source.height })}
          />
        ) : null}
        {hasBox ? (
          <BoxOverlay organisms={organisms} active={orgIndex} done={orgDone} frame={{ w: width, h: MEDIA_H }} img={img} onPick={selectOrg} />
        ) : null}
        {top && !multi ? (
          <View style={styles.boxLabel}>
            <Txt size={13} weight="black">
              {top.species.common_name_ko}, 일치도 {BAND[top.confidence_band]?.label ?? "—"}
            </Txt>
          </View>
        ) : null}
      </View>

      {picker && logData ? (
        <LogPickerSheet
          date={day}
          logs={logData.logs}
          selectedId={log?.id ?? null}
          onPick={(logId) => {
            if (day) discoverStore.chooseLog(day, logId);
            setPicker(false);
          }}
          onClose={() => setPicker(false)}
        />
      ) : null}

      {/* Candidate sheet */}
      <View style={styles.sheet}>
        <View style={styles.grabber} />
        <KeyboardAwareScrollView contentContainerStyle={{ paddingBottom: 12 }}>
          {multi ? (
            <>
              <Txt size={13} weight="bold" color={colors.oceanBlue} style={{ marginTop: 12 }}>
                {`이 사진에서 친구 ${organisms.length}종을 찾았어요`}
              </Txt>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
                {organisms.map((o, i) => {
                  const on = i === orgIndex;
                  const state = orgDone[i];
                  return (
                    <Pressable
                      key={o.position}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={`${i + 1}번 친구 ${orgName(o)}${state ? (state === "skipped" ? ", 건너뜀" : ", 기록함") : ""}`}
                      onPress={() => selectOrg(i)}
                      style={[styles.chip, on ? styles.chipOn : styles.chipOff]}
                    >
                      <Txt size={13} weight="black" color={on ? colors.white : colors.navy}>
                        {`${state ? (state === "skipped" ? "–" : "✓") : i + 1} ${orgName(o)}${o.count > 1 ? ` ×${o.count}` : ""}`}
                      </Txt>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : null}
          <Txt accessibilityRole="header" size={21} weight="black" style={{ marginTop: multi ? 6 : 14 }}>
            {(multi ? `${orgIndex + 1}번 ` : "") +
              (candidates.length
                ? "이 친구가 맞나요?"
                : organism?.group_label
                  ? `${organism.group_label} 같아요. 이름으로 찾아볼까요?`
                  : "AI가 확실한 후보를 찾지 못했어요")}
          </Txt>
          {organism && organism.count > 1 ? (
            <Txt size={13} color={colors.ink2}>
              {`사진에 ${organism.count}마리쯤 보여요`}
            </Txt>
          ) : null}
          <View style={styles.ctxRow}>
            <PinIcon />
            <Txt size={13} color={colors.ink2} style={{ flex: 1 }}>
              {context || "촬영 날짜를 알 수 없는 사진"}
              {match.guessed ? " (시간으로 추정)" : ""}
            </Txt>
            {logData?.logs.length && day ? (
              <Pressable accessibilityRole="button" accessibilityLabel="연결할 로그 바꾸기" onPress={() => setPicker(true)} hitSlop={8}>
                <Txt size={13} weight="bold" color={colors.oceanBlue}>
                  바꾸기
                </Txt>
              </Pressable>
            ) : null}
          </View>
          <View accessibilityRole="radiogroup" style={{ gap: 10, marginTop: 14 }}>
            {candidates.map((c, i) => {
              const sp = c.species;
              const on = !manual && pickedCandidate === i;
              const band = BAND[c.confidence_band] ?? BAND.low;
              const mark = met(sp);
              const note = mark ? `도감에 있는 친구, ${mark.count}번 만났어요` : "도감에 없는 친구예요, 첫 만남이 돼요";
              return (
                <Pressable
                  key={sp.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${i + 1}순위 ${sp.common_name_ko}, 일치도 ${band.label}. ${note}`}
                  onPress={() => discoverStore.patchWork(id, { picked: i, manual: null })}
                  style={[styles.cand, on ? styles.candOn : styles.candOff]}
                >
                  <View style={styles.candArt}>
                    <SpeciesArt sp={sp} w={70} h={40} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={[styles.row, { gap: 6, alignItems: "baseline" }]}>
                      <Txt size={12} weight="extraBold" color={colors.ink2}>
                        {i + 1}순위
                      </Txt>
                      <Txt size={16} weight="black">
                        {sp.common_name_ko}
                      </Txt>
                    </View>
                    <Txt size={12} color={colors.ink2} style={{ fontStyle: "italic" }}>
                      {sp.scientific_name}
                    </Txt>
                    <View style={[styles.row, { gap: 8 }]}>
                      <View style={styles.track}>
                        <View style={[styles.fill, { width: `${band.w}%`, backgroundColor: i === 0 ? colors.oceanBlue : "#9BB2D1" }]} />
                      </View>
                      <Txt size={13} weight="black">
                        {band.label}
                      </Txt>
                    </View>
                    <Txt size={12} color={mark ? colors.ink2 : "#DC2626"}>
                      {note}
                    </Txt>
                  </View>
                  <View style={[styles.radio, on ? styles.radioOn : styles.radioOff]} />
                </Pressable>
              );
            })}
            {manual ? (
              <View accessibilityRole="radio" accessibilityState={{ checked: true }} style={[styles.cand, styles.candOn]}>
                <View style={styles.candArt}>
                  <SpeciesArt sp={manual} w={70} h={40} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt size={12} weight="extraBold" color={colors.ink2}>
                    직접 고른 친구
                  </Txt>
                  <Txt size={16} weight="black">
                    {manual.common_name_ko}
                  </Txt>
                  <Txt size={12} color={colors.ink2} style={{ fontStyle: "italic" }}>
                    {manual.scientific_name}
                  </Txt>
                </View>
                <View style={[styles.radio, styles.radioOn]} />
              </View>
            ) : null}
          </View>

          {searchOpen ? (
            <View style={styles.searchBox}>
              <View style={styles.searchRow}>
                <SearchIcon size={18} color={colors.ink2} />
                <TextInput
                  value={q}
                  onChangeText={setQ}
                  placeholder="생물 이름 (예: 만다린피쉬)"
                  placeholderTextColor={colors.ink3}
                  accessibilityLabel="생물 이름으로 찾기"
                  autoFocus={candidates.length > 0}
                  style={styles.searchInput}
                  returnKeyType="search"
                />
              </View>
              {(search.data?.items ?? []).slice(0, 8).map((sp) => (
                <Pressable
                  key={sp.id}
                  accessibilityRole="button"
                  onPress={() => {
                    discoverStore.patchWork(id, { manual: sp });
                    setSearchOpen(false);
                    setQ("");
                  }}
                  style={styles.searchItem}
                >
                  <Txt size={15} weight="bold">
                    {sp.common_name_ko}
                  </Txt>
                  <Txt size={12} color={colors.ink2} style={{ fontStyle: "italic" }}>
                    {sp.scientific_name}
                  </Txt>
                </Pressable>
              ))}
              {q.trim() && search.data && search.data.items.length === 0 ? (
                <Txt size={13} color={colors.ink2} style={{ paddingVertical: 8 }}>
                  도감에서 찾지 못했어요. 다른 이름으로 찾아보세요.
                </Txt>
              ) : null}
            </View>
          ) : (
            <Pressable accessibilityRole="button" onPress={() => setSearchOpen(true)} style={styles.manual}>
              <Txt size={13} weight="bold" color={colors.oceanBlue} style={{ textDecorationLine: "underline" }}>
                목록에 없어요, 이름으로 직접 찾기
              </Txt>
            </Pressable>
          )}
          {multi ? (
            <Pressable accessibilityRole="button" disabled={saving} onPress={skipOrg} style={styles.manual}>
              <Txt size={13} weight="bold" color={colors.ink2}>
                {`${orgIndex + 1}번 친구는 건너뛸게요`}
              </Txt>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" disabled={saving} onPress={() => void save(true)} style={styles.manual}>
              <Txt size={13} weight="bold" color={colors.ink2}>
                이름은 모르지만 사진만 기록할게요
              </Txt>
            </Pressable>
          )}
          {error ? (
            <Txt size={13} color={colors.coral} align="center">
              {error}
            </Txt>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.actions, { paddingBottom: 12 + insets.bottom }]}>
          <Pressable accessibilityRole="button" onPress={() => setSearchOpen(true)} style={styles.noBtn}>
            <Txt size={15} weight="bold">
              아니에요
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !chosen || saving }}
            disabled={!chosen || saving}
            onPress={() => void save()}
            style={[styles.yesBtn, (!chosen || saving) && { opacity: 0.5 }]}
          >
            <CheckIcon size={18} />
            <Txt size={16} weight="extraBold" color={colors.white}>
              {saving ? "저장 중…" : "이 생물이 맞아요"}
            </Txt>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function DiscoverResultScreen() {
  const router = useRouter();
  const { selected, current, work } = useDiscover();
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const list = useRef<FlatList<string>>(null);
  // Every photo of the run gets a slide, in the order the diver picked them.
  const ids = useMemo(() => selected.filter((id) => work[id]), [selected, work]);
  const index = Math.max(0, ids.indexOf(selected[current]));

  const goTo = useCallback(
    (i: number) => {
      const id = ids[i];
      if (!id) return;
      discoverStore.set({ current: selected.indexOf(id) });
      list.current?.scrollToIndex({ index: i, animated: true });
    },
    [ids, selected],
  );

  /** After a save or skip: slide to the next photo still waiting, or finish with the summary. */
  const next = useCallback(() => {
    const n = discoverStore.nextOpen(discoverStore.get().current);
    if (n < 0) {
      router.replace("/discover/collected");
      return;
    }
    const i = ids.indexOf(discoverStore.get().selected[n]);
    setTimeout(() => goTo(i), 350);
  }, [goTo, ids, router]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1));
    const id = ids[i];
    if (id && id !== selected[current]) discoverStore.set({ current: selected.indexOf(id) });
  };

  const doneCount = ids.filter((id) => work[id]?.saved || work[id]?.skipped).length;

  return (
    <View style={styles.root} onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {height > 0 ? (
        <FlatList
          ref={list}
          data={ids}
          keyExtractor={(id) => id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={onScrollEnd}
          keyboardShouldPersistTaps="handled"
          windowSize={3}
          renderItem={({ item }) => (
            <ResultPage id={item} width={width} height={height} active={item === selected[current]} total={ids.length} onDone={next} />
          )}
        />
      ) : null}

      <SafeAreaView edges={["top"]} style={styles.topBar} pointerEvents="box-none">
        <Pressable accessibilityRole="button" accessibilityLabel="사진 고르기로 돌아가기" onPress={() => (router.canGoBack() ? router.back() : router.replace("/discover"))} style={styles.glassBtn}>
          <ChevronLeft color={colors.white} />
        </Pressable>
        <View style={styles.glassPill}>
          <Txt size={13} weight="bold" color={colors.white}>
            {ids.length > 1 ? `${ids.length}장 중 ${index + 1}번째 · ${doneCount}장 완료` : "사진 1장"}
          </Txt>
        </View>
        <View style={{ width: 44 }} />
      </SafeAreaView>
      {ids.length > 1 ? (
        <View style={styles.dots} pointerEvents="box-none">
          {ids.map((id, i) => {
            const st = work[id];
            const done = !!(st?.saved || st?.skipped);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`${i + 1}번째 사진${done ? ", 완료" : st?.candidates ? ", 결과 나옴" : ", 분석 중"}`}
                onPress={() => goTo(i)}
                hitSlop={6}
                style={[styles.dot, i === index && styles.dotOn, done && styles.dotDone]}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.deepSea },
  row: { flexDirection: "row", alignItems: "center" },
  media: { height: MEDIA_H, backgroundColor: "#1B4F86", overflow: "hidden" },
  orgBox: { position: "absolute", borderRadius: 8 },
  orgBadge: { position: "absolute", left: -2, top: -2, minWidth: 22, height: 22, paddingHorizontal: 5, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  chips: { gap: 8, paddingVertical: 8 },
  chip: { height: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1.5, justifyContent: "center" },
  chipOn: { backgroundColor: colors.oceanBlue, borderColor: colors.oceanBlue },
  chipOff: { backgroundColor: colors.white, borderColor: colors.line },
  glare: { position: "absolute", top: -60, width: 90, height: 520, backgroundColor: "rgba(255,255,255,0.08)", transform: [{ rotate: "18deg" }] },
  box: { position: "absolute", left: 16, right: 18, top: 120, height: 176, borderWidth: 2.5, borderColor: colors.sunny, borderRadius: 10 },
  boxLabel: { position: "absolute", left: 16, bottom: 44, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 4, backgroundColor: colors.sunny },
  topBar: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12 },
  glassBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(9,25,56,0.45)", alignItems: "center", justifyContent: "center" },
  glassPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 4, backgroundColor: "rgba(9,25,56,0.45)" },
  scrubber: { position: "absolute", left: 20, right: 20, top: 334, gap: 6 },
  scrubLabels: { flexDirection: "row", justifyContent: "space-between" },
  timeChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: "rgba(9,25,56,0.55)" },
  scrubTrack: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.3)" },
  scrubHit: { position: "absolute", height: 6, borderRadius: 3, backgroundColor: colors.sunny },
  knob: { position: "absolute", top: -5, width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: colors.white },
  sheet: { flex: 1, marginTop: -28, paddingTop: 10, paddingHorizontal: 20, backgroundColor: colors.mist, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.lineStrong },
  ctxRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  cand: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 12, borderWidth: 2 },
  candOn: { backgroundColor: colors.sky, borderColor: colors.oceanBlue },
  candOff: { backgroundColor: colors.white, borderColor: colors.line },
  candArt: { width: 76, height: 60, borderRadius: 12, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  radio: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.white },
  radioOn: { borderWidth: 7, borderColor: colors.oceanBlue },
  radioOff: { borderWidth: 2, borderColor: "#A9BEDD" },
  manual: { alignSelf: "center", height: 44, justifyContent: "center", marginTop: 4 },
  center: { alignItems: "center", justifyContent: "center", gap: 8 },
  dots: { position: "absolute", top: 384, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.5)" },
  dotOn: { width: 20, backgroundColor: colors.white },
  dotDone: { backgroundColor: colors.sunny },
  searchBox: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, gap: 4 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.mist },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.navy },
  searchItem: { paddingVertical: 10, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
  actions: { flexDirection: "row", gap: 10, paddingTop: 8 },
  noBtn: { width: 110, height: 54, borderRadius: 10, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  yesBtn: { flex: 1, height: 54, borderRadius: 10, backgroundColor: colors.oceanBlue, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
});
