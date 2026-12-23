import { useEffect } from "react";
import { Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { Critter } from "../../components/Critter";
import { CloseIcon, GlobeIcon, ShareIcon } from "../../components/icons";
import { NameTag } from "../../components/ui/NameTag";
import { Txt } from "../../components/ui/Txt";
import { isCritterKind } from "../../data/illustrations";
import { TOTAL_SPECIES } from "../../data/species";
import { localDate } from "../../api/discover";
import { useDiveLogs, useSummary } from "../../api/queries";
import { colors } from "../../theme/tokens";
import { discoverStore, useDiscover } from "./discoverStore";

// 마지막 목표는 도감 전체 종 수(종이 늘면 자동으로 따라가요).
const MILESTONES = [...[10, 20, 30, 50, 80, 120, 200, 250, 300].filter((m) => m < TOTAL_SPECIES), TOTAL_SPECIES];

function Sparkle({ x, y, s, delay }: { x: number; y: number; s: number; delay: number }) {
  const v = useSharedValue(0.3);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!reduced) v.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 700 }), withTiming(0.25, { duration: 700 })), -1));
  }, [v, delay, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ scale: 0.8 + 0.35 * v.value }] }));
  return (
    <Animated.View style={[{ position: "absolute", left: x, top: y }, style]} pointerEvents="none">
      <Svg width={s} height={s} viewBox="0 0 24 24">
        <Path d="M12 2 L14 10 L22 12 L14 14 L12 22 L10 14 L2 12 L10 10 Z" fill={colors.sunny} />
      </Svg>
    </Animated.View>
  );
}

export function DiscoverCollectedScreen() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const { selected, current, work, origin } = useDiscover();
  const fromStack = origin === "stack";
  const photo = discoverStore.currentPhoto();
  const saved = work[selected[current]]?.saved;
  const sp = saved?.species ?? null;
  const isNew = !!saved?.species_summary?.is_new_species_for_user;
  const cand = { isNewForMe: isNew };
  const { data: summary } = useSummary();
  const { data: logData } = useDiveLogs();
  const got = summary?.collected_species ?? 0;
  const goal = MILESTONES.find((m) => m > got) ?? summary?.total_species ?? got;
  const log = saved?.observation.dive_log_id ? logData?.logs.find((l) => l.id === saved.observation.dive_log_id) : undefined;
  const day = photo?.takenAt ? localDate(photo.takenAt) : localDate(new Date().toISOString());
  const meta = { date: day.replace(/-/g, "."), point: log?.point ?? "—", log: log ? `로그 ${log.label}` : "—" };
  const nextIndex = discoverStore.nextOpen(current);
  const hasNext = nextIndex >= 0;
  /** Leaving the flow: drop the session once every photo is done, otherwise keep it to resume. */
  const leave = (go: () => void) => {
    go();
    if (!hasNext) setTimeout(() => discoverStore.reset(), 400);
  };
  /**
   * Close the flow and land back where it started: the picker tab, or the log screen that opened
   * the picker (flow screen + picker = 2). Never pushes, so screens don't pile up.
   */
  const exit = () => {
    if (fromStack && router.canDismiss()) router.dismiss(2);
    else if (router.canGoBack()) router.back();
    else router.navigate("/");
  };
  const art = sp?.art_key && isCritterKind(sp.art_key) ? sp.art_key : null;
  // Several photos in one run: show every friend recorded this time as slides, not only the last.
  // A photo with several animals adds each recorded friend (saved + extra).
  const savedPhotos = selected.filter((id) => work[id]?.saved).length;
  const savedAll = selected.flatMap((id) => {
    const w = work[id];
    return w?.saved ? [w.saved, ...(w.extra ?? [])] : [];
  });
  const multi = savedAll.length > 1;
  const newCount = savedAll.filter((x) => x.species_summary?.is_new_species_for_user).length;
  const next = () => {
    discoverStore.set({ current: nextIndex, pickedCandidate: 0, manual: null });
    // Results are usually ready already (analysed in parallel); the slides open straight away.
    router.replace(discoverStore.get().work[selected[nextIndex]]?.candidates ? "/discover/result" : "/discover/analyzing");
  };

  const stamp = useSharedValue(reduced ? 1 : 2.4);
  const stampOpacity = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!cand.isNewForMe || reduced) return;
    stampOpacity.value = withDelay(700, withTiming(1, { duration: 120 }));
    stamp.value = withDelay(700, withSpring(1, { damping: 9, stiffness: 180 }));
    const t = setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined), 800);
    return () => clearTimeout(t);
  }, [cand.isNewForMe, reduced, stamp, stampOpacity]);
  const stampStyle = useAnimatedStyle(() => ({ opacity: stampOpacity.value, transform: [{ rotate: "-12deg" }, { scale: stamp.value }] }));

  return (
    <SafeAreaView style={styles.root}>
      <Sparkle x={48} y={150} s={16} delay={0} />
      <Sparkle x={330} y={130} s={20} delay={700} />
      <Sparkle x={300} y={470} s={14} delay={1300} />

      <View style={styles.topRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={() => leave(exit)} style={styles.close}>
          <CloseIcon />
        </Pressable>
      </View>

      {multi ? (
        <>
          <Animated.View entering={FadeIn.duration(400)} style={styles.headline}>
            <Txt accessibilityRole="header" size={22} weight="black" align="center">
              {savedAll.length > savedPhotos
                ? `사진 ${savedPhotos}장에서 친구 ${savedAll.length}종을 기록했어요!`
                : `사진 ${savedAll.length}장으로 친구를 기록했어요!`}
            </Txt>
            <Txt size={14} color={colors.ink2} align="center">
              {newCount ? `그중 ${newCount}마리는 도감에 처음 들어왔어요` : "옆으로 넘겨 이번에 만난 친구들을 확인해 보세요"}
            </Txt>
          </Animated.View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={232} decelerationRate="fast" contentContainerStyle={styles.slides}>
            {savedAll.map((x, i) => {
              const s2 = x.species;
              const a2 = s2?.art_key && isCritterKind(s2.art_key) ? s2.art_key : null;
              const fresh = !!x.species_summary?.is_new_species_for_user;
              return (
                <Animated.View key={x.observation.id} entering={reduced ? undefined : FadeInDown.delay(120 * i)} style={styles.slide}>
                  <View style={styles.slideArt}>{a2 ? <Critter kind={a2} width={190} height={92} /> : null}</View>
                  {s2?.catalog_no ? (
                    <Txt size={11} weight="bold" color={colors.ink2}>
                      No.{s2.catalog_no}
                    </Txt>
                  ) : null}
                  <Txt size={17} weight="black" align="center">
                    {s2?.common_name_ko ?? "이름 모를 친구"}
                  </Txt>
                  <Txt size={12} weight="bold" color={fresh ? colors.coral : colors.ink2}>
                    {fresh ? "첫 만남!" : s2 ? `${x.species_summary?.discovery_count ?? 1}번째 만남` : "사진만 기록"}
                  </Txt>
                </Animated.View>
              );
            })}
          </ScrollView>
        </>
      ) : (
        <>
      <Animated.View entering={FadeIn.duration(400)} style={styles.headline}>
        {sp?.catalog_no ? (
          <Txt size={12} weight="bold" tracking={0.08} color={colors.ink2}>
            No.{sp.catalog_no}
          </Txt>
        ) : null}
        <Txt accessibilityRole="header" size={22} weight="black" align="center">
          {!sp ? "사진을 기록해 두었어요" : isNew ? `도감의 ${got || 1}번째 친구가 생겼어요!` : `${sp.common_name_ko}를 또 만났어요!`}
        </Txt>
      </Animated.View>

      <Animated.View entering={reduced ? undefined : FadeInDown.springify().damping(14).delay(150)} style={styles.card}>
        <View style={styles.cardArt}>{art ? <Critter kind={art} width={290} height={138} /> : null}</View>
        <NameTag
          ko={sp?.common_name_ko ?? "이름 모를 친구"}
          en={sp ? `${sp.common_name_en ?? ""}${sp.common_name_en ? ", " : ""}${sp.scientific_name}` : "나중에 도감에서 이름을 붙여 줄 수 있어요"}
          size="md"
          filled
          style={{ marginTop: -20 }}
        />
        <View style={styles.meta}>
          {(
            [
              ["날짜", meta.date],
              ["포인트", meta.point],
              ["로그", meta.log],
            ] as const
          ).map(([k, v], i) => (
            <View key={k} style={[styles.metaCell, i === 1 && styles.metaMid]}>
              <Txt size={12} color={colors.ink2}>
                {k}
              </Txt>
              <Txt size={12} weight="extraBold">
                {v}
              </Txt>
            </View>
          ))}
        </View>
        {cand.isNewForMe ? (
          <Animated.View style={[styles.stamp, stampStyle]} accessibilityLabel="새로운 만남 도장">
            <Txt size={20} weight="black" color={colors.coral} tracking={0.06}>
              신규
            </Txt>
            <Txt size={15} weight="black" color={colors.coral}>
              첫 만남!
            </Txt>
          </Animated.View>
        ) : null}
      </Animated.View>

        </>
      )}

      <Animated.View entering={reduced ? undefined : FadeInDown.delay(500)} style={styles.extras}>
        <View style={styles.quest}>
          <View style={styles.questBadge}>
            <GlobeIcon size={20} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt size={14} weight="black">
              도감 {goal}종까지 {Math.max(goal - got, 0)}종!
            </Txt>
            <View style={styles.qTrack}>
              <View style={[styles.qFill, { width: `${Math.min(got / goal, 1) * 100}%` }]} />
            </View>
          </View>
          <Txt size={13} weight="black">
            {got} / {goal}
          </Txt>
        </View>
      </Animated.View>

      <View style={styles.bottom}>
        {hasNext ? (
          <Pressable accessibilityRole="button" onPress={next} style={styles.primary}>
            <Txt size={16} weight="black" color={colors.white}>
              다음 사진 보기 (남은 사진 {discoverStore.openCount()}장)
            </Txt>
          </Pressable>
        ) : fromStack ? (
          <Pressable accessibilityRole="button" onPress={() => leave(exit)} style={styles.primary}>
            <Txt size={16} weight="black" color={colors.white}>
              완료
            </Txt>
          </Pressable>
        ) : log ? (
          <Pressable accessibilityRole="button" onPress={() => leave(() => router.replace({ pathname: "/log/[id]", params: { id: log.id } }))} style={styles.primary}>
            <Txt size={16} weight="black" color={colors.white}>
              완료
            </Txt>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => leave(() => router.replace("/log/new"))} style={styles.primary}>
            <Txt size={16} weight="black" color={colors.white}>
              이 날의 로그북 쓰기
            </Txt>
          </Pressable>
        )}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {/* From a log screen, finishing returns to that log; jumping to another tab would strand it. */}
          {!fromStack ? (
            <Pressable accessibilityRole="button" onPress={() =>
                leave(() => {
                  if (router.canDismiss()) router.dismissAll();
                  // Land on the 도감 view with this species' detail open (뒤로 → 도감 목록).
                  router.navigate({ pathname: "/dogam", params: sp?.catalog_no ? { view: "book", species: sp.catalog_no } : { view: "book" } });
                })
              } style={styles.secondary}>
              <Txt size={15} weight="bold">
                도감에서 보기
              </Txt>
            </Pressable>
          ) : null}
          {!hasNext && log && !fromStack ? (
            <Pressable accessibilityRole="button" accessibilityLabel="그림일기에 스티커로 붙이기" onPress={() => leave(() => router.replace({ pathname: "/diary/[logId]/decorate", params: { logId: log.id } }))} style={styles.secondary}>
              <Txt size={15} weight="bold">
                그림일기
              </Txt>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="카드 공유하기"
            onPress={() => void Share.share({ message: `Mola에서 ${sp?.common_name_ko ?? "바닷속 친구"}를 만났어요! (${meta.date}${log ? ` ${log.point}` : ""})` })}
            style={styles.square}
          >
            <ShareIcon />
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  topRow: { paddingHorizontal: 12 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headline: { marginTop: 4, alignItems: "center", paddingHorizontal: 20, gap: 4 },
  card: {
    marginTop: 20,
    marginHorizontal: 30,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 18,
    borderRadius: 12,
    backgroundColor: colors.white,
  },
  cardArt: { height: 200, borderRadius: 10, backgroundColor: colors.ghostBg, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  meta: { flexDirection: "row", marginTop: 14 },
  metaCell: { flex: 1, alignItems: "center" },
  metaMid: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.track },
  stamp: { position: "absolute", right: -14, top: 104, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 3, borderColor: colors.coral, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.85)", alignItems: "center" },
  slides: { paddingHorizontal: 30, paddingTop: 20, gap: 12 },
  slide: { width: 220, paddingVertical: 14, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.white, alignItems: "center", gap: 4 },
  slideArt: { width: 196, height: 120, borderRadius: 10, backgroundColor: colors.ghostBg, alignItems: "center", justifyContent: "center", overflow: "hidden", marginBottom: 6 },
  extras: { marginTop: 18, marginHorizontal: 20, gap: 8 },
  quest: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, backgroundColor: "#FFF7DC" },
  questBadge: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderStyle: "dashed", borderColor: colors.navy, backgroundColor: colors.sunny, alignItems: "center", justifyContent: "center" },
  qTrack: { height: 6, borderRadius: 3, marginTop: 6, backgroundColor: "#F3DE95", overflow: "hidden" },
  qFill: { height: 6, borderRadius: 3, backgroundColor: colors.navy },
  bottom: { marginTop: "auto", marginHorizontal: 20, marginBottom: 16, gap: 10 },
  primary: { height: 54, borderRadius: 10, backgroundColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
  secondary: { flex: 1, height: 50, borderRadius: 10, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  square: { width: 50, height: 50, borderRadius: 10, borderWidth: 1.5, borderColor: colors.lineStrong, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
});
