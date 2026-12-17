import { useMemo, useRef, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, UrlTile, type Region } from "react-native-maps";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useScrollToTop } from "expo-router";
import { CloseIcon, SearchIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SITES, type SiteEntry } from "../../data/sites";
import { SITE_ART } from "../../data/illustrations";
import { SITE_COORDS } from "../../data/siteCoords";
import { useSiteStamps } from "../../api/queries";
import { colors, fonts, radii } from "../../theme/tokens";
import { MapBookTabs, type MapBookTab } from "./MapBookTabs";

// Real-world dive-site map. Base is real OpenStreetMap tiles (keyless); a satellite
// toggle swaps in Esri World Imagery. Each landmark site (sites-v1.json) is pinned at
// its coordinate (src/data/siteCoords.ts). Replaces the old custom SVG world map.
const OSM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

// Most sites sit around SE Asia; start there, zoomed out enough to show the spread.
const INITIAL: Region = { latitude: 14, longitude: 120, latitudeDelta: 60, longitudeDelta: 60 };

type Props = { mapBookTab?: { active: MapBookTab; onChange: (tab: MapBookTab) => void } };

export function SiteMapScreen({ mapBookTab }: Props = {}) {
  const router = useRouter();
  const mapRef = useRef<MapView>(null);
  const [sat, setSat] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RN's list ref types don't match useScrollToTop's
  const listRef = useRef<any>(null);
  useScrollToTop(listRef);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const stampsQuery = useSiteStamps();
  const stamps = useMemo(() => stampsQuery.data ?? new Map<string, string>(), [stampsQuery.data]);

  const sites = useMemo(
    () =>
      SITES.map((s) => ({ ...s, collectedOn: stamps.get(s.no) ?? null, coord: SITE_COORDS[s.no] })).filter(
        (s) => s.coord,
      ),
    [stamps],
  );

  const trimmed = q.trim().toLowerCase();
  const listed = useMemo(
    () =>
      sites.filter(
        (s) =>
          !trimmed ||
          s.nameKo.toLowerCase().includes(trimmed) ||
          (s.nameEn?.toLowerCase().includes(trimmed) ?? false) ||
          s.country.toLowerCase().includes(trimmed),
      ),
    [sites, trimmed],
  );

  const focus = (s: (typeof sites)[number]) => {
    setSelected(s.no);
    mapRef.current?.animateToRegion(
      { latitude: s.coord.lat, longitude: s.coord.lng, latitudeDelta: 2.5, longitudeDelta: 2.5 },
      450,
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      {mapBookTab ? (
        <View style={styles.tabsWrap}>
          <MapBookTabs active={mapBookTab.active} onChange={mapBookTab.onChange} />
        </View>
      ) : null}

      <View style={styles.searchRow}>
        <View style={styles.searchBar}>
          <SearchIcon size={18} color={colors.ink2} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="명소 이름, 나라로 검색"
            placeholderTextColor={colors.ink3}
            accessibilityLabel="다이빙 명소 검색"
            style={styles.searchInput}
            returnKeyType="search"
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" onPress={() => setQ("")} hitSlop={8}>
              <CloseIcon size={16} color={colors.ink2} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: sat }}
          accessibilityLabel={sat ? "일반 지도로 보기" : "위성 지도로 보기"}
          onPress={() => setSat((v) => !v)}
          style={[styles.satBtn, sat && styles.satBtnOn]}
        >
          <Txt size={12} weight="bold" color={sat ? colors.white : colors.navy}>
            위성
          </Txt>
        </Pressable>
      </View>

      <View style={styles.mapWrap}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={PROVIDER_DEFAULT}
          initialRegion={INITIAL}
          onPress={() => setSelected(null)}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
        >
          {/* Opaque real-map tiles cover the base provider. */}
          <UrlTile urlTemplate={sat ? SAT : OSM} maximumZ={19} zIndex={-1} />
          {sites.map((s) => {
            const got = !!s.collectedOn;
            const on = selected === s.no;
            return (
              <Marker
                key={s.no}
                coordinate={{ latitude: s.coord.lat, longitude: s.coord.lng }}
                onPress={() => focus(s)}
                tracksViewChanges={false}
                anchor={{ x: 0.5, y: 0.5 }}
                accessibilityLabel={`${s.nameKo}, ${s.country}`}
              >
                <View style={[styles.pin, got ? styles.pinGot : styles.pinGhost, on && styles.pinOn]}>
                  <View style={[styles.pinDot, { backgroundColor: got ? colors.white : colors.oceanBlue }]} />
                </View>
              </Marker>
            );
          })}
        </MapView>
        {/* Tile licenses require visible credit (OSM ODbL / Esri World Imagery terms). */}
        <View pointerEvents="none" style={styles.attribution}>
          <Txt size={10} color={colors.ink2}>
            {sat ? "Esri, Maxar, Earthstar Geographics" : "© OpenStreetMap contributors"}
          </Txt>
        </View>
      </View>

      {/* Selected site card */}
      {selected ? (
        (() => {
          const s = sites.find((x) => x.no === selected);
          if (!s) return null;
          return (
            <Pressable
              style={styles.selCard}
              accessibilityRole="button"
              accessibilityLabel={`${s.nameKo} 명소 상세 보기`}
              onPress={() => router.push({ pathname: "/site/[no]", params: { no: s.no } })}
            >
              <Image source={SITE_ART[s.art]} style={styles.selThumb} contentFit="cover" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={15} weight="bold" numberOfLines={1}>
                  {s.nameKo}
                </Txt>
                <Txt size={12} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
                  {s.country} · {s.region}
                </Txt>
                <Txt size={11} color={s.collectedOn ? colors.oceanBlue : colors.ink3} style={{ marginTop: 4 }}>
                  {s.collectedOn ? `스탬프 획득 · ${s.collectedOn.slice(2).replace(/-/g, ".")}` : "아직 찍지 않은 스탬프"}
                </Txt>
              </View>
            </Pressable>
          );
        })()
      ) : (
        <View style={styles.listPanel}>
          <Txt size={13} weight="bold" color={colors.ink2} style={styles.listTitle}>
            다이빙 명소 {listed.length}
          </Txt>
          <FlatList
            ref={listRef}
            data={listed}
            keyExtractor={(s) => s.no}
            contentContainerStyle={{ paddingBottom: 16 }}
            renderItem={({ item }) => (
              <Pressable
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={`${item.nameKo}, ${item.country} ${item.region}`}
                onPress={() => focus(item)}
              >
                <Image source={SITE_ART[item.art]} style={styles.rowThumb} contentFit="cover" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={14} weight="bold" numberOfLines={1}>
                    {item.nameKo}
                  </Txt>
                  <Txt size={11} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
                    {item.country} · {item.region}
                  </Txt>
                </View>
                {item.collectedOn ? <View style={styles.gotDot} /> : null}
              </Pressable>
            )}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  attribution: {
    position: "absolute",
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "rgba(255,255,255,0.8)",
  },
  root: { flex: 1, backgroundColor: colors.mist },
  tabsWrap: { marginTop: 14, paddingHorizontal: 20 },
  searchRow: { flexDirection: "row", gap: 8, marginTop: 10, marginHorizontal: 20 },
  searchBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchInput: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.navy, paddingVertical: 0 },
  satBtn: {
    width: 56,
    height: 42,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  satBtnOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  mapWrap: { flex: 1, marginTop: 12, marginHorizontal: 20, borderRadius: radii.lg, overflow: "hidden" },
  pin: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.white },
  pinGot: { backgroundColor: colors.oceanBlue },
  pinGhost: { backgroundColor: colors.white, borderColor: colors.oceanBlue },
  pinOn: { transform: [{ scale: 1.35 }] },
  pinDot: { width: 6, height: 6, borderRadius: 3 },
  selCard: {
    position: "absolute",
    left: 20,
    right: 20,
    bottom: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
    ...(Platform.OS === "android" ? { elevation: 6 } : { shadowColor: "#1C1C1E", shadowOpacity: 0.12, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } }),
  },
  selThumb: { width: 56, height: 56, borderRadius: 28 },
  listPanel: {
    maxHeight: 240,
    marginTop: 12,
    marginHorizontal: 20,
    marginBottom: 12,
    padding: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
  },
  listTitle: { marginBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  rowThumb: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.track },
  gotDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.oceanBlue },
});
