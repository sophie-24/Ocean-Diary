import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { Critter } from "../../components/Critter";
import { Txt } from "../../components/ui/Txt";
import { SPECIES, SPECIES_BY_NO } from "../../data/species";
import { SPECIES_FACTS } from "../../data/facts";
import { colors } from "../../theme/tokens";
import type { CollectionMark } from "../../api/queries";
import type { DiveLog } from "../log/logStore";
import { friendDay, pickTodayFriend, type FriendCandidate, type FriendReason } from "./todayFriend";

export type SheetSnap = "peek" | "half" | "full";
export const SHEET_PEEK = 64;

const SPRING = { damping: 22, stiffness: 220, mass: 0.9 };

/**
 * Log summary sheet under the home sea. Collapsed it is one line ("최근 다이빙 · 사이트" or "첫 다이빙 기록하기");
 * drag or tap the handle to raise it to half (the sea keeps swimming above) or full (the sea pauses).
 */
export function HomeSheet({
  height,
  snap,
  onSnap,
  latest,
  peekTitle,
  children,
}: {
  /** Height available for the sheet (screen area above the tab bar minus the header). */
  height: number;
  snap: SheetSnap;
  onSnap: (s: SheetSnap) => void;
  latest?: DiveLog;
  peekTitle: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const stops = useMemo(() => ({ peek: height - SHEET_PEEK, half: height * 0.45, full: 0 }), [height]);
  const y = useSharedValue(stops[snap]);
  const start = useSharedValue(0);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    y.value = withSpring(stops[snap], SPRING);
    // Folded away: next time it opens, it starts from the top.
    if (snap === "peek") scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [snap, stops, y]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onBegin: () => {
      "worklet";
      start.value = y.value;
    },
    onUpdate: (e) => {
      "worklet";
      y.value = Math.max(0, Math.min(stops.peek, start.value + e.translationY));
    },
    onDeactivate: (e) => {
      "worklet";
      // Fling picks the next stop in that direction; otherwise the nearest stop.
      const list: [SheetSnap, number][] = [["full", stops.full], ["half", stops.half], ["peek", stops.peek]];
      let target: SheetSnap = "peek";
      if (e.velocityY < -600) target = y.value > stops.half ? "half" : "full";
      else if (e.velocityY > 600) target = y.value < stops.half ? "half" : "peek";
      else {
        let best = Infinity;
        for (const [k, v] of list) {
          const d = Math.abs(v - y.value);
          if (d < best) {
            best = d;
            target = k;
          }
        }
      }
      y.value = withSpring(target === "full" ? stops.full : target === "half" ? stops.half : stops.peek, SPRING);
      runOnJS(onSnap)(target);
    },
  });

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));

  return (
    <Animated.View style={[styles.sheet, { height }, style]}>
      <GestureDetector gesture={pan}>
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={snap === "peek" ? "로그 요약 펼치기" : "로그 요약 접기"}
            onPress={() => onSnap(snap === "peek" ? "half" : "peek")}
            style={styles.handleArea}
          >
            <View style={styles.handle} />
            <View style={styles.peekRow}>
              <Txt size={14} weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {peekTitle}
              </Txt>
              {latest ? (
                <Txt size={13} weight="medium" color={colors.oceanBlue}>
                  {snap === "peek" ? "올려 보기" : "내리기"}
                </Txt>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => router.push("/log/new")} hitSlop={8}>
                  <Txt size={13} weight="medium" color={colors.oceanBlue}>
                    기록하기
                  </Txt>
                </Pressable>
              )}
            </View>
          </Pressable>
        </View>
      </GestureDetector>
      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: 40 }} scrollEnabled={snap !== "peek"}>
        {children}
      </ScrollView>
    </Animated.View>
  );
}

const daysAgo = (iso: string) => {
  const d = Math.round((Date.now() - new Date(`${iso.slice(0, 10)}T00:00:00`).getTime()) / 86_400_000);
  return d <= 0 ? "오늘" : d === 1 ? "어제" : d < 30 ? `${d}일 전` : iso.slice(0, 10).replace(/-/g, ".");
};

/** Local day number that rolls over at the diver's midnight, also after the app was in the background. */
function useLocalDay() {
  const [day, setDay] = useState(friendDay);
  useEffect(() => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    const timer = setTimeout(() => setDay(friendDay()), next.getTime() - now.getTime());
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setDay(friendDay());
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [day]);
  return day;
}

const FRIEND_CANDIDATES: FriendCandidate[] = SPECIES.map((s) => ({
  no: s.no,
  group: s.group,
  art: s.art,
  regions: s.regions,
  season: SPECIES_FACTS[s.no]?.season,
}));

/** First sentence of a facts text, kept short for the card. */
const firstSentence = (text: string | undefined) => {
  if (!text) return undefined;
  const first = text.match(/^.*?[.요](?=\s|$)/)?.[0] ?? text;
  return first.length > 80 ? `${first.slice(0, 78).trimEnd()}…` : first;
};

const reasonLabel = (r: FriendReason) =>
  r.kind === "season" ? `${r.month}월에 만나기 좋아요`
  : r.kind === "near" ? `${r.country}에서 만날 수 있어요`
  : r.kind === "again" ? "다시 만나고 싶은 친구"
  : "새로운 친구를 소개해요";

/** Sheet body: latest dive card, today's sea friend, recently met species (moved from the old home). */
export function HomeSheetContent({
  latest,
  collection,
  country = null,
  userId = null,
}: {
  latest?: DiveLog;
  collection?: ReadonlyMap<string, CollectionMark>;
  /** Country of the latest dive, for the "near you" days of 오늘의 바다 친구. */
  country?: string | null;
  userId?: string | null;
}) {
  const router = useRouter();
  const marks = useMemo(() => [...(collection?.values() ?? [])], [collection]);
  const day = useLocalDay();
  // 오늘의 바다 친구: an unmet illustrated species, new each local day (see todayFriend.ts for the rules).
  const today = useMemo(
    () => pickTodayFriend({ catalog: FRIEND_CANDIDATES, collected: new Set(collection?.keys() ?? []), day, country, salt: userId ?? "" }),
    [collection, day, country, userId],
  );
  const friend = today ? SPECIES_BY_NO[today.no] : undefined;
  const facts = friend ? SPECIES_FACTS[friend.no] : undefined;
  // The line under the name follows the day's theme: season → when to meet, near → where, else a fun fact.
  const friendLine = !today || !facts ? undefined
    : today.reason.kind === "season" ? firstSentence(facts.season)
    : today.reason.kind === "near" ? firstSentence(facts.where)
    : facts.didYouKnow;
  const recent = useMemo(
    () => marks.filter((m) => SPECIES_BY_NO[m.no]?.art).sort((a, b) => b.latestSeen.localeCompare(a.latestSeen)).slice(0, 8),
    [marks],
  );

  return (
    <View style={{ gap: 28, paddingTop: 4 }}>
      {/* Latest dive */}
      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Txt accessibilityRole="header" size={17} weight="bold">
            최근 다이빙
          </Txt>
          <Pressable accessibilityRole="link" onPress={() => router.navigate("/log")} hitSlop={8}>
            <Txt size={13} weight="medium" color={colors.oceanBlue}>
              로그북 모두 보기
            </Txt>
          </Pressable>
        </View>
        {latest ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${latest.label} ${latest.point}, ${latest.date}`}
            onPress={() => router.push({ pathname: "/log/[id]", params: { id: latest.id } })}
            style={styles.logCard}
          >
            <View style={[styles.logCover, { backgroundColor: latest.coverBg }]}>
              <Critter kind={latest.coverKind} width={64} height={40} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt size={12} weight="bold" color={colors.oceanBlue}>
                {latest.label} · {latest.date.replace(/-/g, ".")}
              </Txt>
              <Txt size={15} weight="bold" numberOfLines={1}>
                {latest.point}
              </Txt>
              <Txt size={12} color={colors.ink2} numberOfLines={1}>
                {latest.region} · {latest.summary}
              </Txt>
            </View>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => router.push("/log/new")} style={[styles.logCard, { justifyContent: "center" }]}>
            <Txt size={14} color={colors.ink2} align="center">
              첫 다이빙을 기록하면 만난 생물이{"\n"}이 바다의 주민이 돼요.
            </Txt>
          </Pressable>
        )}
      </View>

      {/* Today's friend */}
      {friend?.art ? (
        <View style={styles.section}>
          <Txt accessibilityRole="header" size={17} weight="bold">
            오늘의 바다 친구
          </Txt>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: "/species/[no]", params: { no: friend.no } })}
            style={styles.friend}
          >
            <Critter kind={friend.art} width={120} height={72} />
            <View style={{ flex: 1, gap: 4 }}>
              {today ? (
                <Txt size={11} weight="bold" color={colors.oceanBlue}>
                  {reasonLabel(today.reason)}
                </Txt>
              ) : null}
              <Txt size={16} weight="bold">
                {friend.nameKo}
              </Txt>
              <Txt size={13} color={colors.ink2} numberOfLines={3} style={{ lineHeight: 19 }}>
                {friendLine ?? facts?.didYouKnow ?? `${friend.group} 친구예요. 다음 다이빙에서 만나 보세요!`}
              </Txt>
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* Recently met */}
      <View style={styles.section}>
        <Txt accessibilityRole="header" size={17} weight="bold">
          최근 만난 생물
        </Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {recent.length === 0 ? (
            <View style={[styles.recentCard, { width: 220, justifyContent: "center" }]}>
              <Txt size={13} color={colors.ink2} align="center">
                아직 만난 생물이 없어요.{"\n"}발견 탭에서 첫 사진을 올려 보세요!
              </Txt>
            </View>
          ) : null}
          {recent.map((m) => {
            const s = SPECIES_BY_NO[m.no];
            const first = m.count === 1;
            return (
              <Pressable
                key={m.no}
                accessibilityRole="button"
                accessibilityLabel={`${s.nameKo}, ${first ? "첫 만남" : `${m.count}번째 만남`}, ${daysAgo(m.latestSeen)}`}
                onPress={() => router.push({ pathname: "/species/[no]", params: { no: m.no } })}
                style={styles.recentCard}
              >
                <View style={[styles.recentBadge, { backgroundColor: first ? colors.oceanBlue : colors.sky }]}>
                  <Txt size={10} weight="bold" color={first ? colors.white : colors.oceanBlue}>
                    {first ? "신규" : `${m.count}회`}
                  </Txt>
                </View>
                <Critter kind={s.art!} width={104} height={56} />
                <Txt size={13} weight="bold" numberOfLines={1}>
                  {s.nameKo}
                </Txt>
                <Txt size={11} color={colors.ink3}>
                  {daysAgo(m.latestSeen)}
                </Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.mist,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 8,
  },
  handleArea: { paddingTop: 8, paddingBottom: 12, alignItems: "center", gap: 10, minHeight: SHEET_PEEK },
  handle: { width: 36, height: 4, borderRadius: 999, backgroundColor: colors.ghostLine },
  peekRow: { alignSelf: "stretch", flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, paddingHorizontal: 20 },
  section: { paddingHorizontal: 20, gap: 12 },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  logCard: { flexDirection: "row", gap: 12, alignItems: "center", minHeight: 76, padding: 12, borderRadius: 12, backgroundColor: colors.white },
  logCover: { width: 72, height: 52, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  friend: { flexDirection: "row", gap: 12, alignItems: "center", padding: 14, borderRadius: 12, backgroundColor: colors.white },
  recentCard: { width: 128, paddingVertical: 12, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.white, alignItems: "center", gap: 6 },
  recentBadge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
});
