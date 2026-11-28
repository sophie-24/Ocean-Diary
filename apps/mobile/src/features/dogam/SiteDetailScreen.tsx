/**
 * 명소 스탬프 상세 화면
 * 명소의 기본 정보, 위치, 관련 로그북 기록을 보여준다.
 */
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { ChevronLeft, ChevronRight } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SITES } from "../../data/sites";
import { SITE_ART } from "../../data/illustrations";
import { useSiteStamps } from "../../api/queries";
import { colors } from "../../theme/tokens";

const STAMP_SIZE = 120;

export function SiteDetailScreen({ no }: { no: string }) {
  const router = useRouter();
  const site = SITES.find((s) => s.no === no);
  const { data: stamps } = useSiteStamps();
  const collectedOn = stamps?.get(no) ?? null;
  const collected = !!collectedOn;

  const goBack = () => (router.canGoBack() ? router.back() : router.navigate("/dogam"));

  if (!site) {
    return (
      <SafeAreaView style={[styles.root, styles.center]}>
        <Txt size={16} weight="bold">
          찾을 수 없는 명소예요
        </Txt>
        <Pressable onPress={goBack} accessibilityRole="button" style={[styles.backBtn, { marginTop: 16 }]}>
          <ChevronLeft />
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
        {/* Hero */}
        <View style={styles.hero}>
          <SafeAreaView edges={["top"]}>
            <View style={styles.heroBar}>
              <Pressable onPress={goBack} accessibilityRole="button" accessibilityLabel="도감으로 돌아가기" style={styles.backBtn}>
                <ChevronLeft size={20} />
              </Pressable>
              <Txt size={12} weight="bold" color={colors.ink3}>
                명소 스탬프
              </Txt>
              <View style={styles.backBtn} />
            </View>
          </SafeAreaView>

          <View style={styles.stampCenter}>
            <View style={[styles.stamp, collected && styles.tilt]}>
              <Image
                source={SITE_ART[site.art]}
                style={[styles.stampImg, !collected && { opacity: 0.42 }]}
                contentFit="cover"
              />
              {!collected ? <View style={styles.wash} /> : null}
            </View>
            <View style={[styles.ring, collected ? [styles.ringGot, styles.tilt] : styles.ringGhost]} pointerEvents="none" />
          </View>

          <View style={styles.nameArea}>
            <Txt accessibilityRole="header" size={22} weight="bold" align="center">
              {site.nameKo}
            </Txt>
            <Txt size={13} weight="medium" color={colors.ink2} align="center" style={{ marginTop: 4 }}>
              {site.nameEn}
            </Txt>
          </View>
        </View>

        <View style={styles.body}>
          {/* 수집 상태 */}
          {collected ? (
            <View style={styles.collectedBadge}>
              <Txt size={14} weight="bold" color={colors.oceanBlue}>
                스탬프 획득
              </Txt>
              <Txt size={13} color={colors.ink2}>
                {collectedOn?.replace(/-/g, ".")}
              </Txt>
            </View>
          ) : (
            <View style={styles.notYet}>
              <Txt size={14} weight="bold">
                아직 방문하지 않은 명소예요
              </Txt>
              <Txt size={12} color={colors.ink2}>
                이 포인트에서 로그를 작성하면 스탬프가 찍혀요
              </Txt>
            </View>
          )}

          {/* 기본 정보 */}
          <View style={styles.section}>
            <Txt accessibilityRole="header" size={16} weight="bold" style={{ marginBottom: 10 }}>
              기본 정보
            </Txt>
            {([
              ["위치", `${site.country}, ${site.region}`],
              ["카테고리", site.category],
              ["수심", site.depth ?? "정보 없음"],
              ["난이도", site.level ?? "정보 없음"],
            ] as const).map(([k, v]) => (
              <View key={k} style={styles.dlRow}>
                <Txt size={14} color={colors.ink2} style={{ width: 72 }}>
                  {k}
                </Txt>
                <Txt size={14} weight="medium" style={{ flex: 1 }}>
                  {v}
                </Txt>
              </View>
            ))}
          </View>

          {/* 설명 */}
          {site.note ? (
            <View style={[styles.section, { backgroundColor: colors.sky }]}>
              <Txt accessibilityRole="header" size={16} weight="bold" color={colors.oceanBlue} style={{ marginBottom: 6 }}>
                이런 곳이에요
              </Txt>
              <Txt size={14} color={colors.ink2} style={{ lineHeight: 23 }}>
                {site.note}
              </Txt>
            </View>
          ) : null}

          {/* CTA */}
          {!collected ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.navigate("/log/new")}
              style={styles.cta}
            >
              <Txt size={15} weight="bold" color={colors.white}>
                첫 로그 쓰기
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  center: { alignItems: "center", justifyContent: "center" },
  hero: { backgroundColor: colors.white, paddingBottom: 24 },
  heroBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingTop: 4 },
  backBtn: { width: 40, height: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  stampCenter: { width: STAMP_SIZE, height: STAMP_SIZE, alignSelf: "center", marginTop: 16 },
  stamp: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: STAMP_SIZE / 2, overflow: "hidden" },
  stampImg: { width: "100%", height: "100%" },
  wash: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(226,234,244,0.45)" },
  tilt: { transform: [{ rotate: "-6deg" }] },
  ring: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: STAMP_SIZE / 2 },
  ringGot: { borderWidth: 4, borderColor: colors.navy },
  ringGhost: { borderWidth: 2, borderStyle: "dashed", borderColor: colors.ink3 },
  nameArea: { marginTop: 20, paddingHorizontal: 20 },
  body: { paddingTop: 18, paddingHorizontal: 20, gap: 16 },
  collectedBadge: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: colors.sky,
  },
  notYet: { padding: 16, gap: 4, borderRadius: 12, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.line, backgroundColor: colors.ghostBg },
  section: { paddingVertical: 16, paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.white },
  dlRow: { flexDirection: "row", gap: 12, paddingVertical: 5 },
  cta: {
    height: 52,
    borderRadius: 10,
    backgroundColor: colors.oceanBlue,
    alignItems: "center",
    justifyContent: "center",
  },
});
