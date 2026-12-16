import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, UrlTile } from "react-native-maps";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ChevronLeft, PinIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SITES } from "../../data/sites";
import { SITE_ART } from "../../data/illustrations";
import { SITE_COORDS } from "../../data/siteCoords";
import { useSiteStamps } from "../../api/queries";
import { StateView } from "../../components/ui/StateView";
import { colors, radii } from "../../theme/tokens";

const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

export function SiteDetailScreen({ no }: { no: string }) {
  const router = useRouter();
  const stampsQuery = useSiteStamps();
  const stamps = useMemo(() => stampsQuery.data ?? new Map<string, string>(), [stampsQuery.data]);
  const site = SITES.find((s) => s.no === no);
  const coord = SITE_COORDS[no];
  const collectedOn = stamps.get(no) ?? null;

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/dogam"));

  if (!site) {
    return (
      <SafeAreaView edges={["top"]} style={styles.root}>
        <Header onBack={back} />
        <StateView empty="명소를 찾을 수 없어요" />
      </SafeAreaView>
    );
  }

  const got = !!collectedOn;
  const info: [string, string][] = [];
  if (site.depth?.trim()) info.push(["수심", site.depth.replace(/^약\s*/, "") + "m"]);
  if (site.level?.trim()) info.push(["난이도", site.level]);
  info.push(["분류", site.category]);

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <Header onBack={back} title={site.nameKo} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Hero stamp */}
        <View style={styles.heroWrap}>
          <View style={[styles.stamp, got && styles.tilt]}>
            <Image source={SITE_ART[site.art]} style={styles.stampImg} contentFit="cover" />
            <View style={[styles.ring, got ? styles.ringGot : styles.ringGhost]} pointerEvents="none" />
          </View>
        </View>

        {/* Title */}
        <View style={styles.block}>
          <View style={styles.catTag}>
            <Txt size={11} weight="bold" color={colors.oceanBlue}>
              {site.category}
            </Txt>
          </View>
          <Txt size={24} weight="bold" tracking={-0.02} style={{ marginTop: 10 }}>
            {site.nameKo}
          </Txt>
          {site.nameEn ? (
            <Txt size={13} color={colors.ink2} style={{ marginTop: 3 }}>
              {site.nameEn}
            </Txt>
          ) : null}
          <View style={styles.locRow}>
            <PinIcon size={13} color={colors.ink2} />
            <Txt size={13} color={colors.ink2}>
              {site.country} · {site.region}
            </Txt>
          </View>
        </View>

        {/* Info chips */}
        <View style={styles.infoCard}>
          {info.map(([k, v], i) => (
            <View key={k} style={[styles.infoCell, i < info.length - 1 && styles.infoDivide]}>
              <Txt size={15} weight="bold" align="center">
                {v}
              </Txt>
              <Txt size={11} color={colors.ink3} align="center" style={{ marginTop: 3 }}>
                {k}
              </Txt>
            </View>
          ))}
        </View>

        {/* Note */}
        {site.note?.trim() ? (
          <Txt size={15} color={colors.ink2} style={styles.note}>
            {site.note}
          </Txt>
        ) : null}

        {/* Location (real satellite mini-map) */}
        {coord ? (
          <View style={styles.block}>
            <Txt size={16} weight="bold" style={{ marginBottom: 10 }}>
              위치
            </Txt>
            <View style={styles.mapCard}>
              <MapView
                style={StyleSheet.absoluteFill}
                provider={PROVIDER_DEFAULT}
                pointerEvents="none"
                scrollEnabled={false}
                zoomEnabled={false}
                rotateEnabled={false}
                pitchEnabled={false}
                initialRegion={{ latitude: coord.lat, longitude: coord.lng, latitudeDelta: 0.8, longitudeDelta: 0.8 }}
              >
                <UrlTile urlTemplate={SAT} maximumZ={19} zIndex={-1} />
                <Marker coordinate={{ latitude: coord.lat, longitude: coord.lng }} anchor={{ x: 0.5, y: 0.5 }}>
                  <View style={styles.pin}>
                    <View style={styles.pinDot} />
                  </View>
                </Marker>
              </MapView>
            </View>
            <Txt size={12} color={colors.ink3} style={{ marginTop: 8 }}>
              {site.country} · {site.region}
            </Txt>
            <Txt size={10} color={colors.ink3} style={{ marginTop: 2 }}>
              위성 사진: Esri, Maxar, Earthstar Geographics
            </Txt>
          </View>
        ) : null}

        {/* Stamp status */}
        <View style={[styles.statusCard, got ? styles.statusGot : styles.statusGhost]}>
          {got ? (
            <>
              <Txt size={14} weight="bold" color={colors.oceanBlue}>
                스탬프 획득
              </Txt>
              <Txt size={13} color={colors.ink2} style={{ marginTop: 3 }}>
                {collectedOn?.replace(/-/g, ".")}에 이 명소를 다녀왔어요
              </Txt>
            </>
          ) : (
            <>
              <Txt size={14} weight="bold" color={colors.navy}>
                아직 찍지 않은 스탬프
              </Txt>
              <Txt size={13} color={colors.ink2} style={{ marginTop: 3, lineHeight: 19 }}>
                로그에 이 포인트를 적으면 스탬프가 자동으로 찍혀요.
              </Txt>
            </>
          )}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이 명소로 로그 쓰기"
          onPress={() => router.push("/log/new")}
          style={styles.cta}
        >
          <Txt size={15} weight="bold" color={colors.white}>
            이 명소로 로그 쓰기
          </Txt>
        </Pressable>
        <View style={{ height: 24 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ onBack, title }: { onBack: () => void; title?: string }) {
  return (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={onBack} hitSlop={8} style={styles.backBtn}>
        <ChevronLeft size={22} color={colors.navy} />
      </Pressable>
      {title ? (
        <Txt size={16} weight="bold" numberOfLines={1} style={{ flex: 1 }}>
          {title}
        </Txt>
      ) : (
        <View style={{ flex: 1 }} />
      )}
    </View>
  );
}

const STAMP = 150;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, height: 52 },
  backBtn: { width: 40, height: 40, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  scroll: { paddingBottom: 24 },
  heroWrap: { alignItems: "center", paddingTop: 12, paddingBottom: 20 },
  stamp: { width: STAMP, height: STAMP, borderRadius: STAMP / 2, overflow: "hidden" },
  stampImg: { width: "100%", height: "100%" },
  tilt: { transform: [{ rotate: "-4deg" }] },
  ring: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: STAMP / 2 },
  ringGot: { borderWidth: 4, borderColor: colors.navy },
  ringGhost: { borderWidth: 2, borderStyle: "dashed", borderColor: colors.ink3 },
  block: { paddingHorizontal: 20 },
  catTag: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.sm, backgroundColor: colors.sky },
  locRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 10 },
  infoCard: {
    flexDirection: "row",
    marginHorizontal: 20,
    marginTop: 20,
    paddingVertical: 16,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
  },
  infoCell: { flex: 1, alignItems: "center" },
  infoDivide: { borderRightWidth: 1, borderRightColor: colors.line },
  note: { paddingHorizontal: 20, marginTop: 20, lineHeight: 24 },
  mapCard: { height: 170, borderRadius: radii.lg, overflow: "hidden", backgroundColor: colors.track },
  pin: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.oceanBlue, borderWidth: 2, borderColor: colors.white },
  pinDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.white },
  statusCard: { marginHorizontal: 20, marginTop: 24, padding: 16, borderRadius: radii.lg },
  statusGot: { backgroundColor: colors.sky },
  statusGhost: { backgroundColor: colors.white },
  cta: {
    marginHorizontal: 20,
    marginTop: 16,
    height: 52,
    borderRadius: radii.md,
    backgroundColor: colors.oceanBlue,
    alignItems: "center",
    justifyContent: "center",
  },
});
