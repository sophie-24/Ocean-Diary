import { useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { File } from "expo-file-system";
import { CheckIcon, ChevronDown, ChevronRight, DownloadIcon, InfoIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { useKeyboardAwareScroll } from "../../components/ui/KeyboardAware";
import { colors } from "../../theme/tokens";
import { errorMessage } from "../../api/client";
import { newIdempotencyKey, useCreateDiveLog, useDiveLogs, useDiveSites } from "../../api/queries";
import type { ApiSite } from "../../api/types";
import { Field } from "./formParts";
import { KIND_LABEL } from "./logStore";
import { DepthProfile, readProfile } from "./DepthProfile";
import { ImportError, parseDiveFile, type ImportedDive } from "./import/index.ts";
import { buildItems, isReady, setPlace, summary, type ImportItem } from "./import/plan.ts";
import { goToLogbook } from "../../lib/nav";

/** Biggest file we read into memory. A full Subsurface log of a few hundred dives is ~5–15 MB. */
const MAX_BYTES = 30 * 1024 * 1024;

type Stage = "pick" | "review" | "saving" | "done";

const HOWTO: { brand: string; steps: string }[] = [
  { brand: "Garmin Descent", steps: "Garmin Connect 웹(connect.garmin.com) → 활동 열기 → 톱니바퀴 → '원본 내보내기'(.zip 안의 .fit). 휴대폰 '파일' 앱에 저장한 뒤 여기서 골라요." },
  { brand: "Suunto", steps: "Suunto 앱 → 다이브 열기 → 오른쪽 위 메뉴 → 'FIT 파일 내보내기'(앱 최신 버전). 예전 기기는 Suunto DM5 → 내보내기 → UDDF." },
  { brand: "Shearwater", steps: "Shearwater Cloud → 다이브 선택 → 내보내기 → UDDF." },
  { brand: "그 밖의 기기", steps: "무료 프로그램 Subsurface(PC·휴대폰)로 기기에서 다이브를 받은 뒤 → 파일 → 내보내기 → UDDF 또는 Subsurface XML. Mares, Cressi, Aqualung, Oceanic, Scubapro 등 대부분 돼요." },
  { brand: "다른 로그북 앱", steps: "MacDive, Diving Log, DiveMate 등에서 UDDF로 내보내면 돼요." },
];

const fmtDate = (start: string) => `${start.slice(0, 4)}.${start.slice(5, 7)}.${start.slice(8, 10)} ${start.slice(11, 16)}`;

/** A 명소 whose Korean or English name matches the typed point exactly (case-insensitive). */
function matchSite(sites: ApiSite[] | undefined, point: string) {
  const q = point.trim().toLowerCase();
  if (!q || !sites) return undefined;
  return sites.find((s) => s.name_ko.toLowerCase() === q || s.name_en.toLowerCase() === q);
}

export function LogImportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // 다이브 카드의 지역·포인트 칸이 키보드에 가리지 않게.
  const kb = useKeyboardAwareScroll<FlatList<ImportItem>>();
  const { data: logData } = useDiveLogs();
  const { data: sites } = useDiveSites();
  const create = useCreateDiveLog();

  const [stage, setStage] = useState<Stage>("pick");
  const [reading, setReading] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [items, setItems] = useState<ImportItem[]>([]);
  const [openHow, setOpenHow] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [savedCount, setSavedCount] = useState(0);
  /** One idempotency key per dive, kept across retries so a lost response never makes a second log. */
  const keys = useRef(new Map<string, string>());

  const existing = useMemo(() => (logData?.logs ?? []).map((l) => ({ date: l.date, details: l.details as Record<string, unknown> })), [logData]);
  const sum = summary(items);

  const pick = async () => {
    setPickError(null);
    let picked: File[];
    try {
      // "*/*": .uddf / .fit / .ssrf have no standard MIME type, so we filter by content after picking.
      const res = await File.pickFileAsync({ multipleFiles: true, mimeTypes: "*/*" });
      if (res.canceled) return;
      picked = res.result;
    } catch (e) {
      setPickError("파일을 열지 못했어요. 다시 시도해 주세요.");
      return;
    }
    setReading(true);
    const parsed: { fileName: string; dives: ImportedDive[] }[] = [];
    const notes: string[] = [];
    const tz = -new Date().getTimezoneOffset();
    for (const f of picked) {
      try {
        if ((f.size ?? 0) > MAX_BYTES) throw new ImportError("파일이 너무 커요 (30 MB 이하)");
        const bytes = await f.bytes();
        const r = parseDiveFile(f.name, bytes, { fallbackUtcOffsetMin: tz });
        parsed.push({ fileName: f.name, dives: r.dives });
        r.warnings.forEach((w) => notes.push(`${f.name}: ${w}`));
      } catch (e) {
        notes.push(`${f.name}: ${e instanceof ImportError ? e.message : "읽지 못했어요"}`);
      }
    }
    setReading(false);
    const fresh = buildItems(parsed, existing, new Date().toISOString().slice(0, 10));
    // "다른 파일 고르기" adds to the list instead of replacing it.
    const have = new Set(items.map((i) => i.key));
    const next = [...items, ...fresh.filter((i) => !have.has(i.key))].sort((a, b) => a.draft.dive.start.localeCompare(b.draft.dive.start));
    setWarnings((w) => (stage === "pick" ? notes : [...w, ...notes]));
    if (!next.length) {
      setPickError(notes[0] ?? "파일에서 다이브를 찾지 못했어요.");
      return;
    }
    setItems(next);
    setShowErrors(false);
    setStage("review");
  };

  const toggle = (key: string) => setItems((list) => list.map((i) => (i.key === key ? { ...i, selected: !i.selected } : i)));
  const toggleAll = () => {
    const allOn = items.filter((i) => !i.duplicate).every((i) => i.selected);
    setItems((list) => list.map((i) => (i.duplicate ? i : { ...i, selected: !allOn })));
  };

  const save = async () => {
    setShowErrors(true);
    const queue = items.filter((i) => i.selected);
    if (!queue.length || queue.some((i) => !isReady(i))) return;
    setStage("saving");
    setProgress({ done: 0, total: queue.length });
    const errs: Record<string, string> = {};
    let ok = 0;
    for (const [n, item] of queue.entries()) {
      const key = keys.current.get(item.key) ?? newIdempotencyKey("import");
      keys.current.set(item.key, key);
      const site = matchSite(sites, item.point);
      try {
        await create.mutateAsync({
          key,
          body: { ...item.draft.body, region_label: item.region.trim(), point_label: item.point.trim(), site_id: site?.id ?? null, is_draft: false },
        });
        ok++;
      } catch (e) {
        errs[item.key] = errorMessage(e);
      }
      setProgress({ done: n + 1, total: queue.length });
    }
    setFailed(errs);
    setSavedCount((c) => c + ok);
    // Saved dives drop out of the list; failed ones stay selected for a retry.
    setItems((list) => list.filter((i) => !queue.some((q) => q.key === i.key) || errs[i.key]));
    setStage(Object.keys(errs).length ? "review" : "done");
  };

  // ---------- render ----------

  const header = (
    <View style={styles.header}>
      <Pressable accessibilityRole="button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/log"))} style={styles.headerBtn} disabled={stage === "saving"}>
        <Txt size={15} weight="bold" color={colors.ink2}>
          {stage === "done" ? "닫기" : "취소"}
        </Txt>
      </Pressable>
      <Txt accessibilityRole="header" size={16} weight="black">
        다이브 컴퓨터에서 가져오기
      </Txt>
      <View style={styles.headerBtn} />
    </View>
  );

  if (stage === "done") {
    return (
      <SafeAreaView style={styles.root}>
        {header}
        <View style={styles.center}>
          <View style={styles.doneIcon}>
            <CheckIcon size={28} />
          </View>
          <Txt size={20} weight="black" align="center">{`${savedCount}개 다이브를 가져왔어요`}</Txt>
          <Txt size={14} color={colors.ink2} align="center">
            로그북에서 생물·그림일기를 더하거나 내용을 고칠 수 있어요.
          </Txt>
          <Pressable accessibilityRole="button" onPress={() => goToLogbook(router)} style={[styles.primary, { alignSelf: "stretch", marginTop: 12 }]}>
            <Txt size={15} weight="black" color={colors.white}>
              로그북으로
            </Txt>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (stage === "saving") {
    return (
      <SafeAreaView style={styles.root}>
        {header}
        <View style={styles.center} accessibilityLiveRegion="polite">
          <Txt size={18} weight="black">{`저장하는 중… ${progress.done}/${progress.total}`}</Txt>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }]} />
          </View>
          <Txt size={13} color={colors.ink2}>오래된 다이브부터 순서대로 번호를 붙여요.</Txt>
        </View>
      </SafeAreaView>
    );
  }

  if (stage === "pick") {
    return (
      <SafeAreaView edges={["top"]} style={styles.root}>
        {header}
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]}>
          <View style={styles.hero}>
            <DownloadIcon size={28} color={colors.oceanBlue} />
            <Txt size={18} weight="black" align="center">
              다이브 컴퓨터 파일로{"\n"}로그를 한 번에 채워요
            </Txt>
            <Txt size={13} color={colors.ink2} align="center">
              수심·시간·수온·잔압·기체와 수심 그래프가 들어가요. 여러 파일을 한꺼번에 골라도 돼요.
            </Txt>
            <View style={styles.formats}>
              {["UDDF (.uddf)", "FIT (.fit)", "Subsurface (.ssrf, .xml)"].map((f) => (
                <View key={f} style={styles.formatChip}>
                  <Txt size={12} weight="bold" color={colors.oceanBlue}>
                    {f}
                  </Txt>
                </View>
              ))}
            </View>
          </View>

          <Txt accessibilityRole="header" size={15} weight="black" style={{ marginTop: 8 }}>
            파일은 어디서 받나요?
          </Txt>
          <View style={styles.card}>
            {HOWTO.map((h, i) => {
              const open = openHow === h.brand;
              return (
                <View key={h.brand} style={[styles.howRow, i > 0 && styles.howBorder]}>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpenHow(open ? null : h.brand)} style={styles.howHead}>
                    <Txt size={14} weight="bold">
                      {h.brand}
                    </Txt>
                    {open ? <ChevronDown color={colors.ink3} /> : <ChevronRight color={colors.ink3} />}
                  </Pressable>
                  {open ? (
                    <Txt size={13} color={colors.ink2} style={{ lineHeight: 20 }}>
                      {h.steps}
                    </Txt>
                  ) : null}
                </View>
              );
            })}
          </View>
          <View style={styles.note}>
            <InfoIcon size={16} />
            <Txt size={12} color={colors.ink2} style={{ flex: 1 }}>
              파일 속 GPS 좌표는 저장하지 않아요. 장소는 이름만 남겨요. Garmin .zip은 먼저 풀어서 .fit 파일을 골라 주세요.
            </Txt>
          </View>
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
          {pickError ? (
            <Txt size={12} weight="bold" color={colors.coral} accessibilityLiveRegion="assertive">
              {pickError}
            </Txt>
          ) : null}
          <Pressable accessibilityRole="button" disabled={reading} onPress={() => void pick()} style={styles.primary}>
            <Txt size={15} weight="black" color={colors.white}>
              {reading ? "파일 읽는 중…" : "파일 고르기"}
            </Txt>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // review
  const failedCount = Object.keys(failed).length;
  const ctaDisabled = sum.selected === 0;
  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      {header}
      <FlatList
          ref={kb.ref}
          {...kb.scrollProps}
          style={{ flex: 1 }}
          data={items}
          keyExtractor={(i) => i.key}
          ListFooterComponent={<View style={{ height: kb.spacer }} />}
          contentContainerStyle={[styles.content, { paddingBottom: 150 + insets.bottom }]}
          ListHeaderComponent={
            <View style={{ gap: 8 }}>
              <View style={styles.reviewHead}>
                <Txt size={14} weight="bold">{`다이브 ${sum.total}개${sum.duplicates ? ` · 이미 있음 ${sum.duplicates}` : ""}`}</Txt>
                <Pressable accessibilityRole="button" onPress={toggleAll} hitSlop={8}>
                  <Txt size={13} weight="bold" color={colors.oceanBlue}>
                    전체 선택/해제
                  </Txt>
                </Pressable>
              </View>
              {failedCount ? (
                <Txt size={12} weight="bold" color={colors.coral}>{`${failedCount}개를 저장하지 못했어요. 아래에서 확인하고 다시 눌러 주세요.`}</Txt>
              ) : null}
              {warnings.map((w) => (
                <Txt key={w} size={12} color={colors.sunny}>
                  {w}
                </Txt>
              ))}
              <Pressable accessibilityRole="button" onPress={() => void pick()} style={styles.addMore}>
                <Txt size={13} weight="bold" color={colors.ink2}>
                  {reading ? "읽는 중…" : "+ 다른 파일 고르기"}
                </Txt>
              </Pressable>
            </View>
          }
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          renderItem={({ item }) => (
            <DiveCard
              item={item}
              site={matchSite(sites, item.point)}
              error={failed[item.key]}
              showErrors={showErrors}
              onToggle={() => toggle(item.key)}
              onPlace={(field, v) => setItems((list) => setPlace(list, item.key, field, v))}
            />
          )}
        />
      <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
        {showErrors && sum.missing ? (
          <Txt size={12} weight="bold" color={colors.coral} accessibilityLiveRegion="assertive">{`지역·포인트가 빈 다이브가 ${sum.missing}개 있어요`}</Txt>
        ) : (
          <Txt size={12} color={colors.ink2}>{`${sum.selected}개 선택 · 같은 날 다이브는 지역이 함께 채워져요`}</Txt>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: ctaDisabled }}
          disabled={ctaDisabled}
          onPress={() => void save()}
          style={[styles.primary, ctaDisabled && { opacity: 0.4 }]}
        >
          <Txt size={15} weight="black" color={colors.white}>
            {failedCount ? "다시 저장하기" : `${sum.selected}개 로그북에 저장`}
          </Txt>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function DiveCard({
  item,
  site,
  error,
  showErrors,
  onToggle,
  onPlace,
}: {
  item: ImportItem;
  site?: ApiSite;
  error?: string;
  showErrors: boolean;
  onToggle: () => void;
  onPlace: (field: "region" | "point", v: string) => void;
}) {
  const d = item.draft.dive;
  const det = item.draft.body.details;
  const profile = readProfile(det.profile);
  const facts = [
    d.maxDepthM !== undefined ? `최대 ${d.maxDepthM}m` : undefined,
    d.durationSec !== undefined ? `${Math.round(d.durationSec / 60)}분` : undefined,
    d.waterTempC !== undefined ? `${Math.round(d.waterTempC)}°C` : undefined,
    Array.isArray(det.gas) ? String(det.gas[0]) + (det.o2 ? ` ${det.o2}%` : "") : undefined,
  ].filter(Boolean);
  // Ask for the place when the file did not have it (FIT never does).
  const needsPlace = item.selected && (!item.draft.body.region_label || !item.draft.body.point_label);
  return (
    <View style={[styles.card, styles.diveCard, !item.selected && { opacity: 0.55 }, error && { borderColor: colors.coral }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.selected }}
        accessibilityLabel={`${fmtDate(d.start)} 다이브 ${item.selected ? "가져오기 선택됨" : "선택 안 됨"}`}
        onPress={onToggle}
        style={styles.diveHead}
      >
        <View style={[styles.check, item.selected && styles.checkOn]}>{item.selected ? <CheckIcon size={12} /> : null}</View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Txt size={14} weight="black">
              {fmtDate(d.start)}
            </Txt>
            {d.mode !== "scuba" ? <Badge text={KIND_LABEL[d.mode]} /> : null}
            {item.duplicate ? <Badge text="이미 있음" muted /> : null}
          </View>
          <Txt size={12} color={colors.ink2} numberOfLines={1}>
            {[item.point || item.draft.body.point_label, item.region || item.draft.body.region_label].filter(Boolean).join(", ") || "장소 정보 없음"}
          </Txt>
          <Txt size={12} weight="bold" color={colors.navy}>
            {facts.join(" · ")}
          </Txt>
        </View>
      </Pressable>
      {profile ? <DepthProfile profile={profile} height={44} compact /> : null}
      {needsPlace ? (
        <View style={{ gap: 8 }}>
          <Field
            label="지역"
            required
            value={item.region}
            onChangeText={(v) => onPlace("region", v)}
            placeholder="예) 필리핀, 세부 말라파스쿠아"
            error={showErrors && !item.region.trim() ? "지역을 적어 주세요" : undefined}
          />
          <Field
            label="포인트"
            required
            value={item.point}
            onChangeText={(v) => onPlace("point", v)}
            placeholder="예) 가토 섬"
            error={showErrors && !item.point.trim() ? "포인트 이름을 적어 주세요" : undefined}
            hint={site ? `명소 '${site.name_ko}' 스탬프가 도감에 찍혀요` : undefined}
          />
        </View>
      ) : site && item.selected ? (
        <Txt size={11} color={colors.oceanBlue}>{`명소 '${site.name_ko}' 스탬프가 도감에 찍혀요`}</Txt>
      ) : null}
      {error ? (
        <Txt size={12} weight="bold" color={colors.coral}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

function Badge({ text, muted }: { text: string; muted?: boolean }) {
  return (
    <View style={[styles.badge, muted && { backgroundColor: colors.track }]}>
      <Txt size={11} weight="bold" color={muted ? colors.ink2 : colors.oceanBlue}>
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 8, paddingBottom: 8 },
  headerBtn: { width: 64, height: 44, justifyContent: "center", paddingHorizontal: 8 },
  content: { paddingTop: 8, paddingHorizontal: 16, gap: 12 },
  hero: { alignItems: "center", gap: 8, paddingVertical: 20, paddingHorizontal: 16, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  formats: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 4 },
  formatChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.sky },
  card: { borderRadius: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  howRow: { paddingHorizontal: 14, paddingVertical: 4, gap: 4 },
  howBorder: { borderTopWidth: 1, borderTopColor: colors.track },
  howHead: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  note: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  reviewHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  addMore: { height: 40, borderRadius: 10, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  diveCard: { padding: 12, gap: 10 },
  diveHead: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.ghostLine, alignItems: "center", justifyContent: "center", marginTop: 1 },
  checkOn: { backgroundColor: colors.oceanBlue, borderColor: colors.oceanBlue },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.sky },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 28 },
  doneIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.success, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  bar: { alignSelf: "stretch", height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: "hidden" },
  barFill: { height: 6, backgroundColor: colors.oceanBlue },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 12,
    paddingHorizontal: 16,
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.97)",
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  primary: { height: 52, borderRadius: 10, backgroundColor: colors.oceanBlue, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
});
