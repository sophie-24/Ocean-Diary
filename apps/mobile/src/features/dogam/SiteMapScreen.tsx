import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, UrlTile, type Region } from "react-native-maps";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useScrollToTop } from "expo-router";
import { CloseIcon, PinIcon, SearchIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SITES, type SiteEntry } from "../../data/sites";
import { SITE_ART } from "../../data/illustrations";
import { SITE_COORDS } from "../../data/siteCoords";
import { KIND_LABEL, divePointsIn, getPlaceIndex, searchPlaces, type Place } from "../../data/places";
import { geocode, type GeoHit } from "../../data/geocode";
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

/** Something picked from search that isn't one of the 40 stamp sites. */
type Picked = { key: string; name: string; label: string; sub: string; lat: number; lng: number };

type ListItem =
  | { type: "site"; site: SiteEntry & { coord: { lat: number; lng: number } } }
  | { type: "place"; place: Place }
  | { type: "geocode" };

// Small dive-point pins appear once the map is zoomed in this far (latitudeDelta).
const DIVE_PIN_ZOOM = 2.5;

export function SiteMapScreen({ mapBookTab }: Props = {}) {
  const router = useRouter();
  const mapRef = useRef<MapView>(null);
  const [sat, setSat] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- RN's list ref types don't match useScrollToTop's
  const listRef = useRef<any>(null);
  useScrollToTop(listRef);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [region, setRegion] = useState<Region>(INITIAL);
  const [geo, setGeo] = useState<{ state: "idle" | "loading" | "none" | "error"; query: string }>({ state: "idle", query: "" });
  const geoAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 150);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => () => geoAbort.current?.abort(), []);

  const stampsQuery = useSiteStamps();
  const stamps = useMemo(() => stampsQuery.data ?? new Map<string, string>(), [stampsQuery.data]);

  const sites = useMemo(
    () =>
      SITES.map((s) => ({ ...s, collectedOn: stamps.get(s.no) ?? null, coord: SITE_COORDS[s.no] })).filter(
        (s) => s.coord,
      ),
    [stamps],
  );

  const trimmed = debouncedQ.trim().toLowerCase();
  const listed = useMemo(
    () =>
      sites.filter(
        (s) =>
          !trimmed ||
          s.nameKo.toLowerCase().includes(trimmed) ||
          (s.nameEn?.toLowerCase().includes(trimmed) ?? false) ||
          s.country.toLowerCase().includes(trimmed) ||
          s.region.toLowerCase().includes(trimmed),
      ),
    [sites, trimmed],
  );

  // Countries, islands, seas, towns and ~3.5k dive points (data/places). Only searched once
  // the user types, so the 1 MB gazetteer isn't parsed until it's needed.
  const placeHits = useMemo(() => (trimmed ? searchPlaces(getPlaceIndex(), trimmed, 40) : []), [trimmed]);

  const items: ListItem[] = useMemo(() => {
    const out: ListItem[] = listed.map((site) => ({ type: "site", site }));
    if (!trimmed) return out;
    for (const place of placeHits) out.push({ type: "place", place });
    out.push({ type: "geocode" });
    return out;
  }, [listed, placeHits, trimmed]);

  // Dive points around the current view, once zoomed in enough to be useful.
  const nearbyDives = useMemo(() => {
    if (region.latitudeDelta > DIVE_PIN_ZOOM) return [];
    const { latitude, longitude, latitudeDelta, longitudeDelta } = region;
    let minLng = longitude - longitudeDelta / 2;
    let maxLng = longitude + longitudeDelta / 2;
    if (minLng < -180) minLng += 360;
    if (maxLng > 180) maxLng -= 360;
    return divePointsIn(
      getPlaceIndex().places,
      { minLat: latitude - latitudeDelta / 2, maxLat: latitude + latitudeDelta / 2, minLng, maxLng },
      150,
    );
  }, [region]);

  const moveTo = (lat: number, lng: number, delta: number) => {
    mapRef.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: delta, longitudeDelta: delta }, 450);
  };

  const focus = (s: (typeof sites)[number]) => {
    Keyboard.dismiss();
    setPicked(null);
    setSelected(s.no);
    moveTo(s.coord.lat, s.coord.lng, 2.5);
  };

  const focusPlace = (p: Place) => {
    Keyboard.dismiss();
    setSelected(null);
    setPicked({ key: `p${p.id}`, name: p.name, label: KIND_LABEL[p.kind], sub: p.sub, lat: p.lat, lng: p.lng });
    moveTo(p.lat, p.lng, p.delta);
  };

  const focusGeo = (g: GeoHit) => {
    setSelected(null);
    setPicked({ key: `g${g.lat},${g.lng}`, name: g.name, label: "지도 검색", sub: g.sub, lat: g.lat, lng: g.lng });
    moveTo(g.lat, g.lng, g.delta);
  };

  // Not in our data: ask OpenStreetMap where it is, and still move the map there.
  const runGeocode = async (query: string) => {
    const text = query.trim();
    if (!text) return;
    Keyboard.dismiss();
    geoAbort.current?.abort();
    const ctrl = new AbortController();
    geoAbort.current = ctrl;
    setGeo({ state: "loading", query: text });
    try {
      const hit = await geocode(text, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (hit) {
        setGeo({ state: "idle", query: "" });
        focusGeo(hit);
      } else setGeo({ state: "none", query: text });
    } catch {
      if (!ctrl.signal.aborted) setGeo({ state: "error", query: text });
    }
  };

  // Return key: jump to the best match, or fall back to the map search.
  const onSubmit = () => {
    const text = q.trim();
    if (!text) return;
    const now = text.toLowerCase();
    const localSites = sites.filter((s) => s.nameKo.toLowerCase().includes(now) || (s.nameEn?.toLowerCase().includes(now) ?? false));
    if (localSites[0]) return focus(localSites[0]);
    const best = searchPlaces(getPlaceIndex(), text, 1)[0];
    if (best) return focusPlace(best);
    void runGeocode(text);
  };

  const clearSearch = () => {
    setQ("");
    setDebouncedQ("");
    setPicked(null);
    geoAbort.current?.abort();
    setGeo({ state: "idle", query: "" });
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
            onSubmitEditing={onSubmit}
            placeholder="다이빙 포인트, 섬, 나라로 검색"
            placeholderTextColor={colors.ink3}
            accessibilityLabel="다이빙 명소, 섬, 나라 검색"
            style={styles.searchInput}
            returnKeyType="search"
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" onPress={clearSearch} hitSlop={8}>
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
          onRegionChangeComplete={setRegion}
          onPress={() => {
            setSelected(null);
            setPicked(null);
          }}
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
          {nearbyDives.map((p) => (
            <Marker
              key={`d${p.id}`}
              coordinate={{ latitude: p.lat, longitude: p.lng }}
              onPress={() => focusPlace(p)}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 0.5 }}
              accessibilityLabel={`${p.name}, ${KIND_LABEL[p.kind]}`}
            >
              <View style={styles.divePin} />
            </Marker>
          ))}
          {picked ? (
            <Marker
              key={picked.key}
              coordinate={{ latitude: picked.lat, longitude: picked.lng }}
              tracksViewChanges={false}
              anchor={{ x: 0.5, y: 1 }}
              accessibilityLabel={picked.name}
            >
              <View style={styles.pickPin}>
                <View style={styles.pickPinDot} />
              </View>
            </Marker>
          ) : null}
        </MapView>
        {/* Tile licenses require visible credit (OSM ODbL / Esri World Imagery terms). */}
        <View pointerEvents="none" style={styles.attribution}>
          <Txt size={10} color={colors.ink2}>
            {sat ? "Esri, Maxar, Earthstar Geographics" : "© OpenStreetMap contributors"}
            {nearbyDives.length || picked ? " · 포인트 © OSM, Wikidata" : ""}
          </Txt>
        </View>
      </View>

      {/* Picked search result (place / map search) card */}
      {picked ? (
        <View style={styles.selCard} accessible accessibilityLabel={`${picked.name}, ${picked.label}`}>
          <View style={styles.pickThumb}>
            <SearchIcon size={20} color={colors.oceanBlue} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={15} weight="bold" numberOfLines={1}>
              {picked.name}
            </Txt>
            <Txt size={12} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
              {[picked.label, picked.sub].filter(Boolean).join(" · ")}
            </Txt>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={() => setPicked(null)} hitSlop={10}>
            <CloseIcon size={18} color={colors.ink2} />
          </Pressable>
        </View>
      ) : selected ? (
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
            {trimmed ? `검색 결과 ${listed.length + placeHits.length}` : `다이빙 명소 ${listed.length}`}
          </Txt>
          <FlatList
            ref={listRef}
            data={items}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(it) => (it.type === "site" ? `s${it.site.no}` : it.type === "place" ? `p${it.place.id}` : "geo")}
            contentContainerStyle={{ paddingBottom: 16 }}
            renderItem={({ item }) => {
              if (item.type === "site") {
                const s = item.site;
                return (
                  <Pressable
                    style={styles.row}
                    accessibilityRole="button"
                    accessibilityLabel={`${s.nameKo}, ${s.country} ${s.region}`}
                    onPress={() => focus(s)}
                  >
                    <Image source={SITE_ART[s.art]} style={styles.rowThumb} contentFit="cover" />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt size={14} weight="bold" numberOfLines={1}>
                        {s.nameKo}
                      </Txt>
                      <Txt size={11} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
                        {s.country} · {s.region}
                      </Txt>
                    </View>
                    {s.collectedOn ? <View style={styles.gotDot} /> : null}
                  </Pressable>
                );
              }
              if (item.type === "place") {
                const p = item.place;
                return (
                  <Pressable
                    style={styles.row}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}, ${KIND_LABEL[p.kind]}, ${p.sub}`}
                    onPress={() => focusPlace(p)}
                  >
                    <View style={styles.placeIcon}>
                      <PinIcon size={16} color={colors.oceanBlue} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt size={14} weight="bold" numberOfLines={1}>
                        {p.name}
                      </Txt>
                      <Txt size={11} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
                        {KIND_LABEL[p.kind]}
                        {p.sub && p.sub !== KIND_LABEL[p.kind] ? ` · ${p.sub}` : ""}
                      </Txt>
                    </View>
                  </Pressable>
                );
              }
              const loading = geo.state === "loading";
              const msg =
                geo.state === "none" && geo.query === q.trim()
                  ? "지도에서도 찾지 못했어요. 다른 이름으로 검색해 보세요"
                  : geo.state === "error" && geo.query === q.trim()
                    ? "지도 검색에 실패했어요. 연결을 확인하고 다시 눌러 주세요"
                    : "다이빙 명소에 없다면 지도에서 위치를 찾아 이동해요";
              return (
                <Pressable
                  style={styles.row}
                  accessibilityRole="button"
                  accessibilityLabel={`${q.trim()} 지도에서 찾기`}
                  onPress={() => void runGeocode(q)}
                  disabled={loading}
                >
                  <View style={styles.placeIcon}>
                    {loading ? <ActivityIndicator size="small" color={colors.oceanBlue} /> : <SearchIcon size={16} color={colors.oceanBlue} />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt size={14} weight="bold" color={colors.oceanBlue} numberOfLines={1}>
                      ‘{q.trim()}’ 지도에서 찾기
                    </Txt>
                    <Txt size={11} color={colors.ink2} numberOfLines={1} style={{ marginTop: 2 }}>
                      {msg}
                    </Txt>
                  </View>
                </Pressable>
              );
            }}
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
  placeIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.sky },
  pickThumb: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: colors.sky },
  divePin: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.oceanBlue,
    borderWidth: 1.5,
    borderColor: colors.white,
    opacity: 0.85,
  },
  pickPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderBottomRightRadius: 2,
    transform: [{ rotate: "45deg" }],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.navy,
    borderWidth: 2,
    borderColor: colors.white,
  },
  pickPinDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.white },
  gotDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.oceanBlue },
});
