import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { GearIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { useAuth } from "../../api/auth";
import { useCollection, useDiveLogs } from "../../api/queries";
import { colors } from "../../theme/tokens";
import { track } from "../../lib/analytics";
import { useTabReselect } from "../../lib/useTabReselect";
import { useOnboarding } from "../onboarding/onboardingStore";
import { SeaView } from "../sea/SeaView";
import { CreatureCard, SeaToast, SoundPill } from "../sea/SeaCards";
import { useSeaSound } from "../sea/oceanSound";
import { starterStore, useStarter } from "../sea/starterStore";
import { StarterStep } from "../onboarding/StarterStep";
import { lastDiveCountry, latestLog, useNewResidents, useSeaCast } from "../sea/useSea";
import type { SeaActor } from "../sea/composeSea";
import { HomeSheet, HomeSheetContent, SHEET_PEEK, type SheetSnap } from "./HomeSheet";

/**
 * Home = 나의 바다: one full-screen sea (mockups 2-1, 3-2, 3-3) with the logbook summary in a sheet below.
 * Met species swim as vivid residents, unmet ones as faded visitors, so the sea is full from day one.
 */
export function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { nickname: savedNickname, userId } = useAuth();
  const nickname = savedNickname ?? "다이버";
  const { data: collection } = useCollection();
  const { data: logData } = useDiveLogs();
  const { starterNo, loaded: starterLoaded } = useStarter(userId);
  const onboarding = useOnboarding();

  const logs = logData?.logs;
  const latest = useMemo(() => latestLog(logs), [logs]);
  const country = useMemo(() => lastDiveCountry(logs), [logs]);
  const sea = useSeaCast({ collection, starterNo, country });

  const [snap, setSnap] = useState<SheetSnap>("peek");
  const [selected, setSelected] = useState<SeaActor | null>(null);
  const [area, setArea] = useState(0);
  // Tapping 홈 again = back to the first view: sheet down (its list back at the top), card closed.
  useTabReselect(() => {
    setSnap("peek");
    setSelected(null);
  });

  // Divers who saw the intro before the 첫 친구 step existed never picked one, so their sea was all
  // faded visitors. Ask once on home (same picker as onboarding), after the profile has loaded.
  const needStarter = Boolean(userId) && starterLoaded && !starterNo && !onboarding.open && focused;
  const pickStarter = useCallback((no: string) => {
    void starterStore.pick(no);
    track("starter_picked", { species_no: no });
  }, []);

  // Motion and sound stop when home is hidden, the sheet is fully up, or the intro is on top.
  const active = focused && snap !== "full" && !onboarding.open && !needStarter;
  const sound = useSeaSound(active);

  // New residents: glow once + toast.
  const { fresh, clear } = useNewResidents(userId, collection, focused && !onboarding.open);
  const glowIds = useMemo(() => new Set(sea.actors.filter((a) => fresh.has(a.no) && a.role !== "visitor").map((a) => a.id)), [sea.actors, fresh]);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh.size) return;
    setToast(`새 주민 ${fresh.size}종이 이사 왔어요`);
    track("sea_new_residents_shown", { count: fresh.size });
    const t = setTimeout(() => {
      setToast(null);
      clear();
    }, 2600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);

  // sea_view / sea_leave with dwell time.
  const counts = useRef({ residents: 0, visitors: 0 });
  counts.current = { residents: sea.residents, visitors: sea.visitors };
  useFocusEffect(
    useCallback(() => {
      const started = Date.now();
      track("sea_view", { residents: counts.current.residents, visitors: counts.current.visitors });
      return () => {
        track("sea_leave", { duration_ms: Date.now() - started });
        setSelected(null);
      };
    }, []),
  );

  const onPressActor = useCallback((a: SeaActor) => {
    setSelected(a);
    track("sea_creature_tap", { species_no: a.no, role: a.role });
  }, []);

  const label = latest ? `나의 바다 · ${latest.point || latest.region}` : "나의 바다";
  const peekTitle = latest ? `최근 다이빙 · ${latest.point || latest.region}` : "첫 다이빙 기록하기";
  const headerH = insets.top + 150;
  const sheetH = Math.max(SHEET_PEEK + 40, area - insets.top - 56);
  const aboveSheet = SHEET_PEEK + 12;

  return (
    <View style={styles.root} onLayout={(e) => setArea(e.nativeEvent.layout.height)}>
      {/* The reef ends just under the sheet's rounded top. */}
      <View style={[styles.seaBox, { bottom: SHEET_PEEK - 18 }]}>
        <SeaView actors={sea.actors} active={active} onPressActor={onPressActor} glowIds={glowIds} />
      </View>

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 8, height: headerH }]} pointerEvents="box-none">
        <View style={styles.headerRow} pointerEvents="box-none">
          <View style={{ flexShrink: 1, gap: 4 }}>
            <Txt size={12} weight="medium" color={colors.white} numberOfLines={1} style={styles.shadow}>
              {label}
            </Txt>
            <Txt accessibilityRole="header" size={26} weight="bold" color={colors.white} numberOfLines={1} style={styles.shadow}>
              {nickname}님의 바다
            </Txt>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => router.push("/profile")} style={styles.settingsBtn}>
            <GearIcon size={22} color={colors.white} />
          </Pressable>
        </View>
        <View style={styles.counter} accessible accessibilityLabel={`주민 ${sea.residents}종, 손님 ${sea.visitors}종`}>
          <View style={styles.counterItem}>
            <View style={[styles.counterDot, { backgroundColor: colors.white }]} />
            <Txt size={12} color={colors.white}>
              주민 {sea.residents}
            </Txt>
          </View>
          <View style={styles.counterItem}>
            <View style={[styles.counterDot, styles.counterDotDashed]} />
            <Txt size={12} color={colors.darkInkSoft}>
              손님 {sea.visitors}
            </Txt>
          </View>
        </View>
      </View>

      {snap === "peek" ? <SoundPill choice={sound.choice} onPick={sound.set} bottom={aboveSheet} /> : null}
      {toast ? <SeaToast text={toast} bottom={aboveSheet + 56} /> : null}
      {selected && snap === "peek" ? (
        <CreatureCard actor={selected} mark={collection?.get(selected.no)} onClose={() => setSelected(null)} bottom={aboveSheet + 48} />
      ) : null}

      <Modal visible={needStarter} animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
        <StarterStep initial={null} onDone={pickStarter} />
      </Modal>

      {area > 0 ? (
        <HomeSheet height={sheetH} snap={snap} onSnap={setSnap} latest={latest} peekTitle={peekTitle}>
          <HomeSheetContent latest={latest} collection={collection} country={country} userId={userId} />
        </HomeSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0B2D62" },
  seaBox: { position: "absolute", left: 0, right: 0, top: 0 },
  header: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 20, gap: 12 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  shadow: { textShadowColor: "rgba(0,30,80,0.55)", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  settingsBtn: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  counter: {
    alignSelf: "flex-start",
    flexDirection: "row",
    gap: 12,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "rgba(8,24,58,0.55)",
    borderWidth: 1,
    borderColor: "rgba(169,210,255,0.3)",
  },
  counterItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  counterDot: { width: 8, height: 8, borderRadius: 4 },
  counterDotDashed: { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.darkInkSoft },
});
