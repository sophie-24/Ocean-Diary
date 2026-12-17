import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useScrollToTop } from "expo-router";
import { ChevronRight, CloseIcon, SearchIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SPECIES, SPECIES_GROUPS, TOTAL_SPECIES, type SpeciesEntry } from "../../data/species";
import { SITES, SITE_CATEGORIES, type SiteEntry } from "../../data/sites";
import { useCollection, useSiteStamps } from "../../api/queries";
import { StateView } from "../../components/ui/StateView";
import { colors, fonts } from "../../theme/tokens";
import { MapBookTabs, type MapBookTab } from "./MapBookTabs";
import { SpeciesCard } from "./SpeciesCard";
import { SiteStampCard } from "./SiteStampCard";
import { Critter } from "../../components/Critter";
import { Image } from "expo-image";
import { STICKER_ART, STICKER_CATEGORIES, STICKER_NAMES } from "../../data/stickers";

const BASIC_STICKERS = Object.keys(STICKER_ART).length;

type Book = "species" | "sites" | "stickers";
const ALL = "전체";
// TODO: 10종 기념 카드 기능 — 나중에 다시 활성화
// const MILESTONE_STEP = 10;

type DogamScreenProps = { mapBookTab?: { active: MapBookTab; onChange: (tab: MapBookTab) => void } };

export function DogamScreen({ mapBookTab }: DogamScreenProps = {}) {
  const router = useRouter();
  const [book, setBook] = useState<Book>("species");
  // One ref for whichever list is showing (only one is mounted): tapping 탐험 again scrolls it to the top.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const listRef = useRef<any>(null);
  useScrollToTop(listRef);
  const [group, setGroup] = useState(ALL);
  const [siteCat, setSiteCat] = useState(ALL);
  const [searchQ, setSearchQ] = useState("");

  const collectionQuery = useCollection();
  const stampsQuery = useSiteStamps();
  const collected = useMemo(() => collectionQuery.data ?? new Map(), [collectionQuery.data]);
  const stamps = useMemo(() => stampsQuery.data ?? new Map<string, string>(), [stampsQuery.data]);
  const sites = useMemo(() => SITES.map((s) => ({ ...s, collectedOn: stamps.get(s.no) ?? null })), [stamps]);
  const gotCount = collected.size;
  const earnedSpecies = useMemo(() => SPECIES.filter((s) => collected.has(s.no)), [collected]);
  const sitesGot = sites.filter((s) => s.collectedOn).length;

  const groupChips = useMemo(
    () =>
      [ALL, ...SPECIES_GROUPS].map((g) => {
        const inGroup = g === ALL ? SPECIES : SPECIES.filter((s) => s.group === g);
        return { label: g, count: `${inGroup.filter((s) => collected.has(s.no)).length}/${inGroup.length}` };
      }),
    [collected],
  );
  const siteChips = useMemo(
    () =>
      [ALL, ...SITE_CATEGORIES].map((c) => {
        const inCat = c === ALL ? sites : sites.filter((s) => s.category === c);
        return { label: c, count: `${inCat.filter((s) => s.collectedOn).length}/${inCat.length}` };
      }),
    [sites],
  );

  // Search filtering for species & sites
  const trimmedQ = searchQ.trim().toLowerCase();
  const speciesItems = useMemo(
    () =>
      SPECIES.filter(
        (s) =>
          (group === ALL || s.group === group) &&
          (!trimmedQ ||
            s.nameKo.toLowerCase().includes(trimmedQ) ||
            s.nameEn.toLowerCase().includes(trimmedQ) ||
            s.sciName.toLowerCase().includes(trimmedQ)),
      ),
    [group, trimmedQ],
  );
  const siteItems = useMemo(
    () =>
      sites.filter(
        (s) =>
          (siteCat === ALL || s.category === siteCat) &&
          (!trimmedQ ||
            s.nameKo.toLowerCase().includes(trimmedQ) ||
            (s.nameEn?.toLowerCase().includes(trimmedQ) ?? false) ||
            s.country.toLowerCase().includes(trimmedQ)),
      ),
    [siteCat, sites, trimmedQ],
  );

  // TODO: 10종 기념 카드 기능 — 나중에 다시 활성화
  // const nextMilestone = Math.ceil((gotCount + 1) / MILESTONE_STEP) * MILESTONE_STEP;
  // const pct = Math.round((gotCount / TOTAL_SPECIES) * 100);

  const segments = (
    <View accessibilityRole="tablist" style={styles.segment}>
      {(
        [
          ["species", "바다 생물", `${gotCount}/${TOTAL_SPECIES}`],
          ["sites", "명소 스탬프", `${sitesGot}/${SITES.length}`],
          ["stickers", "스티커", `${BASIC_STICKERS + gotCount}`],
        ] as const
      ).map(([key, label, count]) => {
        const on = book === key;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => setBook(key)}
            style={[styles.segItem, on && styles.segOn]}
          >
            <Txt size={13} weight="bold" color={on ? colors.navy : colors.ink2}>
              {label}
            </Txt>
            <Txt size={13} weight="medium" color={colors.ink2}>
              {count}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );

  const stickerHeader = (
    <View>
      {mapBookTab ? (
        <View style={styles.mapBookWrap}>
          <MapBookTabs active={mapBookTab.active} onChange={mapBookTab.onChange} />
        </View>
      ) : null}
      {segments}
      <Txt size={13} color={colors.ink2} style={styles.sitesIntro}>
        그림일기를 꾸미는 스티커예요. 발견에서 생물을 식별하면 그 생물 스티커가 기본 스티커 뒤에 하나씩 추가돼요.
      </Txt>
    </View>
  );

  const header = (
    <View>
      {/* MapBookTabs (지도/도감 토글) — 지도 탭과 동일하게 상단 타이틀 없음 */}
      {mapBookTab ? (
        <View style={styles.mapBookWrap}>
          <MapBookTabs active={mapBookTab.active} onChange={mapBookTab.onChange} />
        </View>
      ) : null}

      {segments}

      {/* Search bar — 바다 생물 / 명소 스탬프 아래 */}
      <View style={styles.searchBar}>
        <SearchIcon size={18} color={colors.ink2} />
        <TextInput
          value={searchQ}
          onChangeText={setSearchQ}
          placeholder={book === "species" ? "이름, 영문명, 학명으로 검색" : "명소 이름, 나라로 검색"}
          placeholderTextColor={colors.ink3}
          accessibilityLabel={book === "species" ? "생물 검색" : "명소 검색"}
          style={styles.searchInput}
          returnKeyType="search"
        />
        {searchQ ? (
          <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" onPress={() => setSearchQ("")} hitSlop={8}>
            <CloseIcon size={16} color={colors.ink2} />
          </Pressable>
        ) : null}
      </View>

      {book === "species" ? null : (
        <Txt size={13} color={colors.ink2} style={styles.sitesIntro}>
          난파선, 수중 조각, 동굴처럼 생물이 아닌 이유로 찾아가는 다이빙 명소예요. 로그에 포인트를 적으면 스탬프가 찍혀요.
        </Txt>
      )}

      {/* TODO: 10종 기념 카드 — 나중에 활성화
      {book === "species" ? (
        <>
          <View style={styles.progressRow}>
            <Txt size={20} weight="bold" color={colors.oceanBlue}>
              {gotCount}
            </Txt>
            <Txt size={14} color={colors.ink3}>
              / {TOTAL_SPECIES}종
            </Txt>
            <Txt size={12} color={colors.ink2} style={{ marginLeft: "auto" }}>
              {nextMilestone - gotCount}종 더 모으면{" "}
              <Txt size={12} weight="bold" color={colors.navy}>
                {nextMilestone}종 기념 카드
              </Txt>
            </Txt>
          </View>
          <View
            style={styles.track}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: TOTAL_SPECIES, now: gotCount, text: `${pct}%` }}
          >
            <View style={[styles.fill, { width: `${pct}%` }]} />
          </View>
        </>
      ) : null}
      */}

      {/* 제보하기 배너 — 도감에 없는 생물/명소 제보 */}
      {mapBookTab ? (
        <Pressable
          onPress={() => router.navigate("/discover/report" as never)}
          accessibilityRole="button"
          accessibilityLabel="도감에 없는 생물이나 명소를 제보하세요"
          style={styles.reportBanner}
        >
          <View style={styles.reportBadge}>
            <Txt size={14} style={{ lineHeight: 18 }}>📝</Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={12} weight="bold" color={colors.navy} style={{ lineHeight: 17 }}>
              도감에 없는 생물이 있나요?
            </Txt>
            <Txt size={12} color={colors.ink2} style={{ lineHeight: 17 }}>
              학명을 알려주시면 추가할게요
            </Txt>
          </View>
          <ChevronRight size={12} color={colors.ink3} strokeWidth={2.5} />
        </Pressable>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
        {(book === "species" ? groupChips : siteChips).map((c) => {
          const on = (book === "species" ? group : siteCat) === c.label;
          return (
            <Pressable
              key={c.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${c.label} ${c.count}`}
              onPress={() => (book === "species" ? setGroup(c.label) : setSiteCat(c.label))}
              style={[styles.chip, on ? styles.chipOn : styles.chipOff]}
            >
              <Txt size={13} weight="bold" color={on ? colors.white : colors.navy}>
                {c.label}{" "}
                <Txt size={13} weight="medium" color={on ? colors.white : colors.navy} style={{ opacity: 0.7 }}>
                  {c.count}
                </Txt>
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ height: 8 }} />
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      {book === "species" ? (
        <FlatList<SpeciesEntry>
          ref={listRef}
          key="species"
          data={speciesItems}
          keyExtractor={(s) => s.no}
          numColumns={2}
          ListHeaderComponent={header}
          columnWrapperStyle={styles.columns}
          contentContainerStyle={styles.list}
          initialNumToRender={8}
          windowSize={7}
          ListFooterComponent={<StateView error={collectionQuery.error} onRetry={() => void collectionQuery.refetch()} />}
          refreshing={collectionQuery.isRefetching}
          onRefresh={() => void collectionQuery.refetch()}
          renderItem={({ item }) => {
            const mark = collected.get(item.no);
            return (
              <SpeciesCard
                species={item}
                collected={!!mark}
                collectedDate={mark?.firstSeen ?? null}
                isNew={mark?.isNew}
                onPress={() => router.push({ pathname: "/species/[no]", params: { no: item.no } })}
              />
            );
          }}
        />
      ) : book === "sites" ? (
        <FlatList<SiteEntry & { collectedOn: string | null }>
          ref={listRef}
          key="sites"
          data={siteItems}
          keyExtractor={(s) => s.no}
          numColumns={2}
          ListHeaderComponent={header}
          columnWrapperStyle={styles.columns}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <SiteStampCard
              site={item}
              onPress={() => router.push({ pathname: "/site/[no]", params: { no: item.no } })}
            />
          )}
          ListFooterComponent={<StateView error={stampsQuery.error} onRetry={() => void stampsQuery.refetch()} />}
        />
      ) : (
        <ScrollView ref={listRef} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {stickerHeader}
          {/* 기본 스티커 (먼저) */}
          <Txt size={14} weight="bold" color={colors.navy} style={styles.stickerSection}>
            기본 스티커 {BASIC_STICKERS}
          </Txt>
          {STICKER_CATEGORIES.map((c) => (
            <View key={c.key} style={styles.basicWrap}>
              <Txt size={12} weight="bold" color={colors.ink2} style={{ marginBottom: 10 }}>
                {c.label}
              </Txt>
              <View style={styles.grid4}>
                {c.items.map((k) => (
                  <View key={k} style={styles.cell4}>
                    <Image source={STICKER_ART[k]} style={{ width: 54, height: 54 }} contentFit="contain" />
                    <Txt size={9} color={colors.ink3} numberOfLines={1} align="center">
                      {STICKER_NAMES[k]}
                    </Txt>
                  </View>
                ))}
              </View>
            </View>
          ))}
          {/* 내 생물 스티커 — 수집한 것만 하나씩 추가 */}
          <Txt size={14} weight="bold" color={colors.navy} style={styles.stickerSection}>
            내 생물 스티커 {earnedSpecies.length}
          </Txt>
          {earnedSpecies.length === 0 ? (
            <Txt size={13} color={colors.ink3} style={[styles.basicWrap, { lineHeight: 20 }]}>
              아직 없어요. 발견에서 생물을 식별하면 여기에 하나씩 모여요.
            </Txt>
          ) : (
            <View style={[styles.basicWrap, styles.grid3]}>
              {earnedSpecies.map((sp) => (
                <View key={sp.no} style={styles.cell3}>
                  {sp.art ? <Critter kind={sp.art} width={94} height={48} /> : null}
                  <Txt size={11} weight="bold" color={colors.navy} numberOfLines={1} align="center" style={{ marginTop: 4 }}>
                    {sp.nameKo}
                  </Txt>
                </View>
              ))}
            </View>
          )}
          <View style={{ height: 32 }} />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  list: { paddingTop: 12, paddingBottom: 32, gap: 10 },
  columns: { gap: 10, paddingHorizontal: 20 },
  mapBookWrap: { marginTop: 14, paddingHorizontal: 20 },
  segment: { flexDirection: "row", marginTop: 8, marginHorizontal: 20, padding: 3, borderRadius: 10, backgroundColor: "#EDF2F9" },
  segItem: { flex: 1, height: 34, borderRadius: 7, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  segOn: { backgroundColor: colors.white },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 10,
    marginHorizontal: 20,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  searchInput: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.navy, paddingVertical: 0 },
  // TODO: 10종 기념 카드 — 나중에 활성화
  // progressRow: { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 16, marginHorizontal: 20 },
  // track: { height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: "hidden", marginTop: 8, marginHorizontal: 20 },
  // fill: { height: 4, borderRadius: 2, backgroundColor: colors.oceanBlue },
  reportBanner: {
    marginHorizontal: 20,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: colors.ghostBg,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  reportBadge: { width: 28, height: 28, borderRadius: 8, backgroundColor: "#D6E4F5", alignItems: "center", justifyContent: "center" },
  sitesIntro: { marginTop: 12, marginHorizontal: 20 },
  chips: { gap: 6, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 2 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 8, justifyContent: "center" },
  chipOn: { backgroundColor: colors.navy },
  chipOff: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  stickerSection: { marginTop: 22, marginHorizontal: 20, marginBottom: 2 },
  basicWrap: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 8 },
  grid4: { flexDirection: "row", flexWrap: "wrap" },
  cell4: { width: "25%", alignItems: "center", gap: 3, paddingVertical: 8 },
  grid3: { flexDirection: "row", flexWrap: "wrap" },
  cell3: { width: "33.3333%", alignItems: "center", paddingVertical: 10 },
});
