import { useCallback, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import * as MediaLibrary from "expo-media-library/legacy";
import { captureRef } from "react-native-view-shot";
import { Canvas as SkiaCanvas, Path as SkiaPath } from "@shopify/react-native-skia";
import Svg, { Path as SvgPath } from "react-native-svg";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import { Critter } from "../../components/Critter";
import { ChevronLeft, CloseIcon, DownloadIcon, ShareIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import type { CritterKind } from "../../data/illustrations";
import { SPECIES_BY_NO } from "../../data/species";
import { STICKER_ART, STICKER_CATEGORIES, STICKER_NAMES, type StickerKind } from "../../data/stickers";
import { colors, fonts } from "../../theme/tokens";
import type { BrushStroke, DiveLog, PlacedSticker } from "../log/logStore";
import { useCollection, useDiveLog, useUpdateDiveLog } from "../../api/queries";
import { errorMessage } from "../../api/client";
import { StateView } from "../../components/ui/StateView";
import { DRAW_H, DRAW_W, StickerArt, itemSize } from "./DiaryCanvas";
import { Manuscript } from "./Manuscript";

const INK = "#3B4C86";
/** Polyfill for Array.findLastIndex (not available in all Hermes versions). */
function findLastIndex<T>(arr: T[], pred: (item: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i;
  return -1;
}
const BRUSH_COLORS = [INK, "#2563EB", "#DC2626", "#D97706", "#16A34A", "#1C1C1E", "#FFFFFF"];
const BRUSH_SIZES = [2, 4, 8];

function PlacedItem({
  item,
  selected,
  onSelect,
  onChange,
  onDelete,
}: {
  item: PlacedSticker;
  selected: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<PlacedSticker>) => void;
  onDelete: () => void;
}) {
  const { w, h } = itemSize(item);
  const x = useSharedValue(item.x);
  const y = useSharedValue(item.y);
  const s = useSharedValue(item.scale);
  const r = useSharedValue(item.rot);
  const start = useSharedValue({ x: 0, y: 0, s: 1, r: 0 });

  const commit = (nx: number, ny: number, ns: number, nr: number) => onChange({ x: nx, y: ny, scale: ns, rot: nr });

  const pan = usePanGesture({
    onBegin: () => {
      "worklet";
      start.value = { x: x.value, y: y.value, s: s.value, r: r.value };
      runOnJS(onSelect)();
    },
    onUpdate: (e) => {
      "worklet";
      x.value = Math.min(DRAW_W - 20, Math.max(-w + 20, start.value.x + e.translationX));
      y.value = Math.min(DRAW_H - 20, Math.max(-h + 20, start.value.y + e.translationY));
    },
    onDeactivate: () => {
      "worklet";
      runOnJS(commit)(x.value, y.value, s.value, r.value);
    },
  });
  const pinch = usePinchGesture({
    onBegin: () => {
      "worklet";
      start.value = { x: x.value, y: y.value, s: s.value, r: r.value };
    },
    onUpdate: (e) => {
      "worklet";
      s.value = Math.min(2.6, Math.max(0.35, start.value.s * e.scale));
    },
    onDeactivate: () => {
      "worklet";
      runOnJS(commit)(x.value, y.value, s.value, r.value);
    },
  });
  const rotate = useRotationGesture({
    onUpdate: (e) => {
      "worklet";
      r.value = start.value.r + (e.rotation * 180) / Math.PI;
    },
    onDeactivate: () => {
      "worklet";
      runOnJS(commit)(x.value, y.value, s.value, r.value);
    },
  });
  const tap = useTapGesture({
    onDeactivate: () => {
      "worklet";
      runOnJS(onSelect)();
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch, rotate, tap);

  const style = useAnimatedStyle(() => ({
    position: "absolute",
    left: x.value,
    top: y.value,
    width: w,
    height: h,
    transform: [{ rotate: `${r.value}deg` }, { scale: s.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={style} accessibilityRole="button" accessibilityLabel={`${item.type === "sticker" ? STICKER_NAMES[item.kind] : "생물"} 스티커, 끌어서 옮기고 두 손가락으로 크기·회전`}>
        <StickerArt item={item} />
        {selected ? (
          <>
            <View pointerEvents="none" style={styles.selBox} />
            <Pressable accessibilityRole="button" accessibilityLabel="스티커 삭제" onPress={onDelete} hitSlop={10} style={styles.delete}>
              <CloseIcon size={12} color={colors.white} strokeWidth={3} />
            </Pressable>
          </>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

export function DiaryDecorateScreen({ logId }: { logId: string }) {
  const { data: log, isLoading, error, refetch } = useDiveLog(logId);
  if (!log) {
    return (
      <SafeAreaView style={[styles.root, { justifyContent: "center" }]}>
        <StateView loading={isLoading} error={error} onRetry={() => void refetch()} empty="기록을 찾을 수 없어요" />
      </SafeAreaView>
    );
  }
  return <DiaryDecorateInner key={log.id} log={log} />;
}

function DiaryDecorateInner({ log }: { log: DiveLog }) {
  const logId = log.id;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const update = useUpdateDiveLog();
  const { data: collection } = useCollection();
  const [layout, setLayout] = useState<PlacedSticker[]>(log?.layout ?? []);
  const [selected, setSelected] = useState<string | null>(null);
  const [cat, setCat] = useState<string>("mine");
  const [tool, setTool] = useState<"sticker" | "brush">("sticker");
  const [brushColor, setBrushColor] = useState(INK);
  const [brushWidth, setBrushWidth] = useState(3);
  const [activePath, setActivePath] = useState<string | null>(null);
  const pathParts = useRef<string[]>([]);
  // Host element ref for react-native-view-shot.
  const pageRef = useRef<ComponentRef<typeof View>>(null);

  const pageW = Math.min(366, width - 24);
  const drawScale = (pageW - 28) / DRAW_W;

  const mine: CritterKind[] = Array.from(
    new Set([
      ...log.stickers,
      ...Array.from(collection?.keys() ?? []).map((no) => SPECIES_BY_NO[no]?.art).filter((k): k is CritterKind => !!k),
    ]),
  );

  const add = (item: Omit<PlacedSticker, "id" | "x" | "y" | "scale" | "rot">) => {
    const id = `${Date.now()}`;
    const placed = { ...item, id, x: DRAW_W / 2 - 50 + (layout.length % 4) * 12, y: DRAW_H / 2 - 50, scale: item.type === "sticker" ? 0.8 : 1, rot: 0 } as PlacedSticker;
    setLayout((l) => [...l, placed]);
    setSelected(id);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  };
  const change = (id: string) => (patch: Partial<PlacedSticker>) => setLayout((l) => l.map((it) => (it.id === id ? ({ ...it, ...patch } as PlacedSticker) : it)));
  // Bring the touched sticker to the front.
  const select = (id: string) => () => {
    setSelected(id);
    setLayout((l) => {
      const i = l.findIndex((it) => it.id === id);
      return i < 0 || i === l.length - 1 ? l : [...l.slice(0, i), ...l.slice(i + 1), l[i]];
    });
  };

  /* ── Brush drawing ── */
  const startBrush = useCallback(
    (bx: number, by: number) => {
      setSelected(null);
      pathParts.current = [`M${bx.toFixed(1)} ${by.toFixed(1)}`];
      setActivePath(pathParts.current.join(" "));
    },
    [],
  );
  const extendBrush = useCallback((bx: number, by: number) => {
    pathParts.current.push(`L${bx.toFixed(1)} ${by.toFixed(1)}`);
    if (pathParts.current.length % 3 === 0) setActivePath(pathParts.current.join(" "));
  }, []);
  const finishBrush = useCallback(() => {
    const d = pathParts.current.join(" ");
    if (pathParts.current.length > 2) {
      const id = `brush_${Date.now()}`;
      setLayout((l) => [...l, { id, type: "brush" as const, path: d, color: brushColor, strokeWidth: brushWidth, x: 0, y: 0, scale: 1, rot: 0 }]);
    }
    pathParts.current = [];
    setActivePath(null);
  }, [brushColor, brushWidth]);
  const undoBrush = () => {
    setLayout((l) => {
      const idx = findLastIndex(l, (it) => it.type === "brush");
      return idx < 0 ? l : [...l.slice(0, idx), ...l.slice(idx + 1)];
    });
  };
  const brushPan = usePanGesture({
    onBegin: (e: { x: number; y: number }) => {
      "worklet";
      runOnJS(startBrush)(e.x, e.y);
    },
    onUpdate: (e: { x: number; y: number }) => {
      "worklet";
      runOnJS(extendBrush)(e.x, e.y);
    },
    onDeactivate: () => {
      "worklet";
      runOnJS(finishBrush)();
    },
  });

  const done = () => {
    if (update.isPending) return;
    update.mutate(
      { id: logId, patch: { sticker_layout: layout.map((it) => ({ ...it, x: Math.round(it.x), y: Math.round(it.y) })), is_draft: false } },
      { onSuccess: () => router.replace({ pathname: "/log/[id]", params: { id: logId } }) },
    );
  };

  const [saved, setSaved] = useState(false);

  const captureImage = async () => {
    setSelected(null);
    await new Promise((r) => setTimeout(r, 50));
    return captureRef(pageRef as never, { format: "png", quality: 1 });
  };

  const share = async () => {
    try {
      const uri = await captureImage();
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "그림일기 공유" });
    } catch {
      // Capture is not available in every runtime (e.g. web preview); sharing is best-effort.
    }
  };

  const saveToGallery = async () => {
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== "granted") return;
      const uri = await captureImage();
      await MediaLibrary.saveToLibraryAsync(uri);
      setSaved(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      // Best-effort on platforms that don't support media library.
    }
  };

  const d = new Date(`${log.date}T00:00:00`);
  const trayItems =
    cat === "mine"
      ? mine.map((k) => ({ key: k, type: "critter" as const, kind: k }))
      : (STICKER_CATEGORIES.find((c) => c.key === cat)?.items ?? []).map((k) => ({ key: k, type: "sticker" as const, kind: k }));

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="글쓰기로 돌아가기" onPress={() => router.back()} style={styles.hit}>
          <ChevronLeft />
        </Pressable>
        <View accessibilityRole="tablist" accessibilityLabel="로그 보기" style={styles.tabs}>
          <View accessibilityRole="tab" accessibilityState={{ selected: true }} style={[styles.tabItem, styles.tabItemOn]}>
            <Txt size={13} weight="black">
              그림일기
            </Txt>
          </View>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            onPress={() => router.replace({ pathname: "/log/[id]", params: { id: logId } })}
            style={styles.tabItem}
          >
            <Txt size={13} weight="bold" color={colors.ink2}>
              다이빙 기록
            </Txt>
          </Pressable>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="갤러리에 저장" onPress={saveToGallery} style={styles.hit}>
            {saved ? <Txt size={11} weight="bold" color={colors.success}>저장됨</Txt> : <DownloadIcon />}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="이미지로 공유하기" onPress={share} style={styles.hit}>
            <ShareIcon />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={done} style={[styles.hit, { width: 52 }]}>
            <Txt size={15} weight="black" color={colors.oceanBlue}>
              {update.isPending ? "저장…" : "완료"}
            </Txt>
          </Pressable>
        </View>
      </View>

      <View style={{ alignItems: "center", marginTop: 6 }}>
        <View ref={pageRef} collapsable={false} style={[styles.page, { width: pageW }]}>
          <View style={styles.dateRow}>
            <Txt size={19} style={styles.crayon}>
              <Txt size={19} style={[styles.crayon, { color: colors.oceanBlue }]}>
                {d.getFullYear()}
              </Txt>
              년{" "}
              <Txt size={19} style={[styles.crayon, { color: colors.oceanBlue }]}>
                {d.getMonth() + 1}
              </Txt>
              월{" "}
              <Txt size={19} style={[styles.crayon, { color: colors.oceanBlue }]}>
                {d.getDate()}
              </Txt>
              일{" "}
              <Txt size={19} style={[styles.crayon, { color: colors.oceanBlue }]}>
                {"일월화수목금토"[d.getDay()]}
              </Txt>
              요일
            </Txt>
            <Txt size={15} style={styles.crayon} numberOfLines={1}>
              {log.point}
            </Txt>
          </View>
          <View style={[styles.drawing, { height: DRAW_H * drawScale + 4 }]}>
            <View style={{ width: DRAW_W, height: DRAW_H, transform: [{ scale: drawScale }], transformOrigin: "top left" }}>
              <Pressable accessible={false} onPress={() => setSelected(null)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
              {layout
                .filter((it) => it.type !== "brush")
                .map((it) => (
                  <PlacedItem
                    key={it.id}
                    item={it}
                    selected={selected === it.id}
                    onSelect={select(it.id)}
                    onChange={change(it.id)}
                    onDelete={() => {
                      setLayout((l) => l.filter((x) => x.id !== it.id));
                      setSelected(null);
                    }}
                  />
                ))}
              {/* Completed brush strokes rendered as SVG (view-shot compatible) */}
              {layout.some((it) => it.type === "brush") && (
                <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${DRAW_W} ${DRAW_H}`} pointerEvents="none">
                  {layout
                    .filter((it): it is BrushStroke => it.type === "brush")
                    .map((it) => (
                      <SvgPath key={it.id} d={it.path} stroke={it.color} strokeWidth={it.strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                    ))}
                </Svg>
              )}
              {/* Active brush stroke (Skia canvas for smooth drawing) */}
              {tool === "brush" && (
                <GestureDetector gesture={brushPan}>
                  <View style={[StyleSheet.absoluteFill, { zIndex: 10 }]}>
                    <SkiaCanvas style={{ flex: 1 }}>
                      {activePath ? <SkiaPath path={activePath} color={brushColor} style="stroke" strokeWidth={brushWidth} strokeCap="round" strokeJoin="round" /> : null}
                    </SkiaCanvas>
                  </View>
                </GestureDetector>
              )}
            </View>
            {layout.length === 0 ? (
              <View pointerEvents="none" style={styles.emptyHint}>
                <Txt size={13} weight="bold" color={colors.ink3}>
                  {tool === "brush" ? "손가락으로 그림을 그려 보세요" : "아래에서 스티커를 눌러 붙여 보세요"}
                </Txt>
              </View>
            ) : null}
          </View>
          <View style={{ alignItems: "center", marginTop: 8 }}>
            <Manuscript text={log.diary ?? ""} rows={3} cell={(pageW - 30) / 12} />
          </View>
        </View>
      </View>
      <Txt size={11} weight="bold" color={update.isError ? colors.coral : colors.ink2} align="center" style={{ marginTop: 8 }} accessibilityLiveRegion="polite">
        {update.isError ? `${errorMessage(update.error)} 완료를 다시 눌러 주세요.` : "끌어서 옮기고, 두 손가락으로 크기와 방향을 바꿔요"}
      </Txt>

      <View style={[styles.tray, { paddingBottom: 12 + insets.bottom }]}>
        <View style={styles.grabber} />
        <View accessibilityRole="tablist" accessibilityLabel="꾸미기 도구" style={styles.tools}>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: tool === "sticker" }} onPress={() => setTool("sticker")} style={[styles.tool, tool === "sticker" && styles.toolOn]}>
            <Txt size={14} weight={tool === "sticker" ? "black" : "bold"} color={tool === "sticker" ? colors.navy : colors.ink3}>
              스티커
            </Txt>
          </Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: tool === "brush" }} onPress={() => setTool("brush")} style={[styles.tool, tool === "brush" && styles.toolOn]}>
            <Txt size={14} weight={tool === "brush" ? "black" : "bold"} color={tool === "brush" ? colors.navy : colors.ink3}>
              붓
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: false }}
            onPress={() => router.push({ pathname: "/diary/[logId]/write", params: { logId } })}
            style={styles.tool}
          >
            <Txt size={14} weight="bold" color={colors.ink3}>
              글 고치기
            </Txt>
          </Pressable>
        </View>
        {tool === "sticker" ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cats} accessibilityRole="tablist">
              {[{ key: "mine", label: `내 생물 ${mine.length}` }, ...STICKER_CATEGORIES].map((c) => {
                const on = cat === c.key;
                return (
                  <Pressable key={c.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setCat(c.key)} style={[styles.cat, on ? styles.catOn : styles.catOff]}>
                    <Txt size={13} weight={on ? "extraBold" : "medium"} color={on ? colors.white : colors.navy}>
                      {c.label}
                    </Txt>
                  </Pressable>
                );
              })}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.items}>
              {trayItems.map((t) => (
                <Pressable
                  key={t.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.type === "sticker" ? STICKER_NAMES[t.kind as StickerKind] : "내 생물"} 스티커 붙이기`}
                  onPress={() => add(t.type === "sticker" ? { type: "sticker", kind: t.kind as StickerKind } : { type: "critter", kind: t.kind as CritterKind })}
                  style={styles.item}
                >
                  {t.type === "sticker" ? (
                    <Image source={STICKER_ART[t.kind as StickerKind]} style={{ width: 56, height: 56 }} contentFit="contain" />
                  ) : (
                    <Critter kind={t.kind as CritterKind} width={60} height={44} />
                  )}
                  <Txt size={10} weight="bold" numberOfLines={1}>
                    {t.type === "sticker" ? STICKER_NAMES[t.kind as StickerKind] : (Object.values(SPECIES_BY_NO).find((s) => s.art === t.kind)?.nameKo ?? "")}
                  </Txt>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : (
          <View style={styles.brushTray}>
            <View style={styles.brushSection}>
              <Txt size={12} weight="bold" color={colors.ink2} style={{ marginBottom: 8 }}>
                색상
              </Txt>
              <View style={styles.brushRow}>
                {BRUSH_COLORS.map((c) => (
                  <Pressable
                    key={c}
                    accessibilityRole="button"
                    accessibilityLabel={`붓 색상 ${c}`}
                    onPress={() => setBrushColor(c)}
                    style={[styles.colorDot, { backgroundColor: c, borderColor: c === "#FFFFFF" ? colors.line : c }, brushColor === c && styles.colorDotOn]}
                  />
                ))}
              </View>
            </View>
            <View style={styles.brushSection}>
              <Txt size={12} weight="bold" color={colors.ink2} style={{ marginBottom: 8 }}>
                굵기
              </Txt>
              <View style={styles.brushRow}>
                {BRUSH_SIZES.map((s) => (
                  <Pressable
                    key={s}
                    accessibilityRole="button"
                    accessibilityLabel={`붓 굵기 ${s}`}
                    onPress={() => setBrushWidth(s)}
                    style={[styles.sizeDot, brushWidth === s && styles.sizeDotOn]}
                  >
                    <View style={{ width: s * 2.5 + 4, height: s * 2.5 + 4, borderRadius: 99, backgroundColor: brushColor === "#FFFFFF" ? colors.ink3 : brushColor }} />
                  </Pressable>
                ))}
                <View style={{ flex: 1 }} />
                <Pressable accessibilityRole="button" accessibilityLabel="붓 되돌리기" onPress={undoBrush} style={styles.undoBtn}>
                  <Txt size={13} weight="bold" color={colors.oceanBlue}>
                    되돌리기
                  </Txt>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8 },
  hit: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  page: { paddingTop: 10, paddingHorizontal: 12, paddingBottom: 12, borderRadius: 6, backgroundColor: "#FFFEF8" },
  dateRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: 8, borderWidth: 2, borderColor: INK, borderRadius: 4 },
  tabs: { flexDirection: "row", padding: 3, borderRadius: 10, backgroundColor: colors.line },
  tabItem: { height: 34, paddingHorizontal: 12, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  tabItemOn: { backgroundColor: colors.white },
  tools: { flexDirection: "row", gap: 18, paddingTop: 6, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: colors.line },
  tool: { height: 40, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  toolOn: { borderBottomColor: colors.oceanBlue },
  crayon: { fontFamily: fonts.diary, color: INK, lineHeight: 22 },
  drawing: { marginTop: 8, borderWidth: 2, borderColor: INK, borderRadius: 4, overflow: "hidden", backgroundColor: "#FFFEF8" },
  emptyHint: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  selBox: { position: "absolute", top: -4, left: -4, right: -4, bottom: -4, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.oceanBlue, borderRadius: 6 },
  delete: { position: "absolute", right: -12, top: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
  tray: { marginTop: "auto", paddingTop: 8, backgroundColor: colors.white, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line },
  cats: { gap: 6, paddingHorizontal: 20, paddingTop: 10 },
  cat: { height: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1.5, justifyContent: "center" },
  catOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  catOff: { backgroundColor: colors.white, borderColor: colors.line },
  items: { gap: 10, paddingHorizontal: 20, paddingTop: 10 },
  item: { width: 76, height: 92, borderRadius: 12, borderWidth: 1, borderColor: "#E8E2CF", backgroundColor: "#FFFEF8", alignItems: "center", justifyContent: "center", gap: 4 },
  brushTray: { paddingHorizontal: 20, paddingTop: 12, gap: 12 },
  brushSection: {},
  brushRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  colorDot: { width: 32, height: 32, borderRadius: 16, borderWidth: 2 },
  colorDotOn: { borderWidth: 3, borderColor: colors.oceanBlue, transform: [{ scale: 1.15 }] },
  sizeDot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  sizeDotOn: { borderColor: colors.oceanBlue, backgroundColor: colors.ghostBg },
  undoBtn: { paddingHorizontal: 14, height: 36, borderRadius: 8, borderWidth: 1.5, borderColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
});
