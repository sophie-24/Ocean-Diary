import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { goToLogbook } from "../../lib/nav";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import * as MediaLibrary from "expo-media-library/legacy";
import { captureRef } from "react-native-view-shot";
import { Canvas as SkiaCanvas, Path as SkiaPath, Skia } from "@shopify/react-native-skia";
import Svg, { Path as SvgPath } from "react-native-svg";
import Animated, { runOnJS, useAnimatedStyle, useDerivedValue, useSharedValue } from "react-native-reanimated";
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
const SCALE_MIN = 0.35;
const SCALE_MAX = 2.6;
const ERASER_SIZES = [8, 14, 24];

/** Points of a brush path ("M x y L x y …") as a flat [x0, y0, x1, y1, …] array. */
function parsePoints(d: string): number[] {
  return (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}
const toPath = (pts: number[]) => pts.reduce((acc, v, i) => (i % 2 ? `${acc} ${v.toFixed(1)}` : `${acc}${i ? " L" : "M"}${v.toFixed(1)}`), "");

function segDist2(ax: number, ay: number, bx: number, by: number, px: number, py: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const qx = ax + t * dx - px;
  const qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}

let pieceSeq = 0;
/** Erase a circle from a stroke. Returns null when the stroke is untouched, else the remaining pieces (maybe none). */
function eraseStroke(st: BrushStroke, pts: number[], cx: number, cy: number, r: number): BrushStroke[] | null {
  const rr = (r + st.strokeWidth / 2) ** 2;
  const n = pts.length / 2;
  const hit = (i: number) => (pts[2 * i] - cx) ** 2 + (pts[2 * i + 1] - cy) ** 2 <= rr;
  const out: number[][] = [];
  let run: number[] = [];
  let touched = false;
  for (let i = 0; i < n; i++) {
    if (hit(i)) {
      touched = true;
      if (run.length) out.push(run);
      run = [];
      continue;
    }
    run.push(pts[2 * i], pts[2 * i + 1]);
    // A long segment can cross the eraser even when both of its ends are outside it.
    if (i < n - 1 && !hit(i + 1) && segDist2(pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3], cx, cy) <= rr) {
      touched = true;
      out.push(run);
      run = [];
    }
  }
  if (!touched) return null;
  if (run.length) out.push(run);
  return out.filter((p) => p.length >= 4).map((p) => ({ ...st, id: `${st.id}~${(pieceSeq++).toString(36)}`, path: toPath(p) }));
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
  // Size buttons change `item.scale` from outside the gesture.
  useEffect(() => {
    s.value = item.scale;
  }, [item.scale, s]);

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
      s.value = Math.min(SCALE_MAX, Math.max(SCALE_MIN, start.value.s * e.scale));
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
  const [tool, setTool] = useState<"sticker" | "brush" | "eraser">("sticker");
  const [brushColor, setBrushColor] = useState(INK);
  const [brushWidth, setBrushWidth] = useState(4);
  const [eraserSize, setEraserSize] = useState(ERASER_SIZES[1]);
  const autosave = useUpdateDiveLog();
  /** 완성본 보기: after 완료 (or after 글 고치기), show the finished page read-only; 완료 there → 로그북. */
  const [preview, setPreview] = useState(false);
  const { show } = useLocalSearchParams<{ show?: string }>();
  const savedLayout = useRef(layout);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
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

  /* ── Undo history (brush + eraser) ── */
  const history = useRef<PlacedSticker[][]>([]);
  const pushHistory = useCallback(() => {
    history.current = [...history.current.slice(-29), layoutRef.current];
  }, []);
  const undo = () => {
    const prev = history.current.pop();
    if (prev) setLayout(prev);
  };
  const clearSelection = useCallback(() => setSelected(null), []);

  /* ── Brush ──
   * The live stroke is built in a shared value on the UI thread and drawn by Skia straight from it, so a touch
   * move costs no JS work and no React re-render (that per-move setState on the whole screen was the lag).
   * Only the finished stroke goes into React state. */
  const live = useSharedValue("");
  const liveGen = useSharedValue(0);
  const lastPt = useSharedValue({ x: 0, y: 0 });
  const livePath = useDerivedValue(() => (live.value ? (Skia.Path.MakeFromSVGString(live.value) ?? Skia.Path.Make()) : Skia.Path.Make()));
  const finishBrush = useCallback(
    (d: string, gen: number) => {
      pushHistory();
      const id = `brush_${Date.now()}`;
      setLayout((l) => [...l, { id, type: "brush" as const, path: d, color: brushColor, strokeWidth: brushWidth, x: 0, y: 0, scale: 1, rot: 0 }]);
      // Keep the live stroke until the SVG copy has rendered, so the line never blinks.
      setTimeout(() => {
        if (liveGen.value === gen) live.value = "";
      }, 80);
    },
    [brushColor, brushWidth, pushHistory, live, liveGen],
  );
  const brushPan = usePanGesture({
    onBegin: (e: { x: number; y: number }) => {
      "worklet";
      liveGen.value += 1;
      lastPt.value = { x: e.x, y: e.y };
      live.value = `M${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
      runOnJS(clearSelection)();
    },
    onUpdate: (e: { x: number; y: number }) => {
      "worklet";
      const dx = e.x - lastPt.value.x;
      const dy = e.y - lastPt.value.y;
      if (dx * dx + dy * dy < 2.25) return;
      lastPt.value = { x: e.x, y: e.y };
      live.value = `${live.value} L${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
    },
    onFinalize: () => {
      "worklet";
      let d = live.value;
      if (!d) return;
      // A tap leaves a dot.
      if (d.indexOf("L") < 0) d = `${d} L${(lastPt.value.x + 0.3).toFixed(1)} ${lastPt.value.y.toFixed(1)}`;
      runOnJS(finishBrush)(d, liveGen.value);
    },
  });

  /* ── Eraser: wipes brush strokes only (stickers have their own × button) ── */
  const eraserX = useSharedValue(-999);
  const eraserY = useSharedValue(-999);
  const pointsCache = useRef(new Map<string, number[]>());
  const eraseLast = useRef<{ x: number; y: number } | null>(null);
  const erasePushed = useRef(false);
  const eraseAt = useCallback(
    (x: number, y: number) => {
      // Sample along the finger path so a fast swipe doesn't skip over thin lines.
      const from = eraseLast.current ?? { x, y };
      eraseLast.current = { x, y };
      const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / (eraserSize / 2)));
      let cur = layoutRef.current;
      let changed = false;
      for (let k = 1; k <= steps; k++) {
        const cx = from.x + ((x - from.x) * k) / steps;
        const cy = from.y + ((y - from.y) * k) / steps;
        const next: PlacedSticker[] = [];
        for (const it of cur) {
          if (it.type !== "brush") {
            next.push(it);
            continue;
          }
          let pts = pointsCache.current.get(it.id);
          if (!pts) {
            pts = parsePoints(it.path);
            pointsCache.current.set(it.id, pts);
          }
          const pieces = eraseStroke(it, pts, cx, cy, eraserSize);
          if (pieces === null) next.push(it);
          else {
            changed = true;
            next.push(...pieces);
          }
        }
        cur = next;
      }
      if (!changed) return;
      if (!erasePushed.current) {
        pushHistory();
        erasePushed.current = true;
      }
      layoutRef.current = cur;
      setLayout(cur);
    },
    [eraserSize, pushHistory],
  );
  const beginErase = useCallback(
    (x: number, y: number) => {
      setSelected(null);
      eraseLast.current = null;
      erasePushed.current = false;
      eraseAt(x, y);
    },
    [eraseAt],
  );
  const eraserPan = usePanGesture({
    onBegin: (e: { x: number; y: number }) => {
      "worklet";
      eraserX.value = e.x;
      eraserY.value = e.y;
      runOnJS(beginErase)(e.x, e.y);
    },
    onUpdate: (e: { x: number; y: number }) => {
      "worklet";
      eraserX.value = e.x;
      eraserY.value = e.y;
      runOnJS(eraseAt)(e.x, e.y);
    },
    onFinalize: () => {
      "worklet";
      eraserX.value = -999;
      eraserY.value = -999;
    },
  });
  const eraserCursor = useAnimatedStyle(() => ({
    position: "absolute",
    left: eraserX.value - eraserSize,
    top: eraserY.value - eraserSize,
    width: eraserSize * 2,
    height: eraserSize * 2,
    borderRadius: eraserSize,
    opacity: eraserX.value < -900 ? 0 : 1,
  }));

  /* ── Sticker size buttons (pinch still works too) ── */
  const selItem = layout.find((it) => it.id === selected && it.type !== "brush");
  const resize = (dir: 1 | -1) => {
    if (!selItem) return;
    const next = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round((selItem.scale + dir * 0.15) * 100) / 100));
    setLayout((l) => l.map((it) => (it.id === selItem.id ? ({ ...it, scale: next } as PlacedSticker) : it)));
    void Haptics.selectionAsync().catch(() => undefined);
  };

  /* ── Saving / leaving ── */
  const serialize = (l: PlacedSticker[]) => l.map((it) => ({ ...it, x: Math.round(it.x), y: Math.round(it.y) }));
  /** Save decorations without finishing, so leaving this screen (글 고치기, back, 다이빙 기록) never loses them. */
  const persistLayout = () => {
    if (layout === savedLayout.current) return;
    savedLayout.current = layout;
    autosave.mutate({ id: logId, patch: { sticker_layout: serialize(layout) } });
  };
  /** Open the dive record as a fresh screen on top of the tabs (no older copy of it left underneath). */
  const openLog = () => {
    router.dismissAll();
    router.push({ pathname: "/log/[id]", params: { id: logId, from: "diary" } });
  };
  const editText = () => {
    setSelected(null);
    persistLayout();
    router.push({ pathname: "/diary/[logId]/write", params: { logId, mode: "edit" } });
  };

  const showFinished = () => {
    setSelected(null);
    setTool("sticker");
    setPreview(true);
  };
  const done = () => {
    if (update.isPending) return;
    update.mutate(
      { id: logId, patch: { sticker_layout: serialize(layout), is_draft: false } },
      {
        onSuccess: () => {
          savedLayout.current = layout;
          showFinished();
        },
      },
    );
  };
  // Back from 글 고치기 → 고치기 완료 (DiaryWriteScreen passes show=done): show the finished version.
  useEffect(() => {
    if (show !== "done") return;
    showFinished();
    router.setParams({ show: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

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
        <Pressable accessibilityRole="button" accessibilityLabel={preview ? "다시 꾸미기" : "돌아가기"} onPress={() => {
          if (preview) {
            setPreview(false);
            return;
          }
          persistLayout();
          if (router.canGoBack()) router.back();
          else openLog();
        }} style={styles.hit}>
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
            onPress={() => {
              persistLayout();
              openLog();
            }}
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
          <Pressable accessibilityRole="button" accessibilityLabel={preview ? "완료, 로그북으로" : "완료"} onPress={preview ? () => goToLogbook(router) : done} style={[styles.hit, { width: 52 }]}>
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
            <View pointerEvents={preview ? "none" : "auto"} style={{ width: DRAW_W, height: DRAW_H, transform: [{ scale: drawScale }], transformOrigin: "top left" }}>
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
                      <SkiaPath path={livePath} color={brushColor} style="stroke" strokeWidth={brushWidth} strokeCap="round" strokeJoin="round" />
                    </SkiaCanvas>
                  </View>
                </GestureDetector>
              )}
              {tool === "eraser" && (
                <GestureDetector gesture={eraserPan}>
                  <View style={[StyleSheet.absoluteFill, { zIndex: 10 }]}>
                    <Animated.View pointerEvents="none" style={[styles.eraserCursor, eraserCursor]} />
                  </View>
                </GestureDetector>
              )}
            </View>
            {layout.length === 0 && !preview ? (
              <View pointerEvents="none" style={styles.emptyHint}>
                <Txt size={13} weight="bold" color={colors.ink3}>
                  {tool === "brush" ? "손가락으로 그림을 그려 보세요" : tool === "eraser" ? "지울 붓 그림이 없어요" : "아래에서 스티커를 눌러 붙여 보세요"}
                </Txt>
              </View>
            ) : null}
          </View>
          <View style={{ alignItems: "center", marginTop: 8 }}>
            <Manuscript text={log.diary ?? ""} rows={3} cell={(pageW - 30) / 12} />
          </View>
        </View>
      </View>
      {preview ? (
        <View style={[styles.finishedBar, { paddingBottom: 12 + insets.bottom }]}>
          <Txt size={15} weight="black" align="center">
            그림일기를 저장했어요
          </Txt>
          <Txt size={12} color={colors.ink2} align="center">
            위의 저장·공유 버튼으로 사진첩에 남길 수 있어요
          </Txt>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            <Pressable accessibilityRole="button" onPress={() => setPreview(false)} style={styles.finishedSecondary}>
              <Txt size={14} weight="bold">
                다시 꾸미기
              </Txt>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="완료, 로그북으로" onPress={() => goToLogbook(router)} style={styles.finishedPrimary}>
              <Txt size={15} weight="black" color={colors.white}>
                완료
              </Txt>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
      {selItem && !update.isError && tool === "sticker" ? (
        <View style={styles.sizeBar}>
          <Txt size={12} weight="bold" color={colors.ink2}>
            크기
          </Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="스티커 작게" disabled={selItem.scale <= SCALE_MIN} onPress={() => resize(-1)} style={[styles.sizeBtn, selItem.scale <= SCALE_MIN && { opacity: 0.4 }]}>
            <Txt size={18} weight="black" color={colors.oceanBlue}>
              −
            </Txt>
          </Pressable>
          <Txt size={12} weight="bold" align="center" style={{ width: 44, fontVariant: ["tabular-nums"] }} accessibilityLiveRegion="polite">
            {`${Math.round(selItem.scale * 100)}%`}
          </Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="스티커 크게" disabled={selItem.scale >= SCALE_MAX} onPress={() => resize(1)} style={[styles.sizeBtn, selItem.scale >= SCALE_MAX && { opacity: 0.4 }]}>
            <Txt size={18} weight="black" color={colors.oceanBlue}>
              +
            </Txt>
          </Pressable>
        </View>
      ) : (
        <Txt size={11} weight="bold" color={update.isError ? colors.coral : colors.ink2} align="center" style={{ marginTop: 8 }} accessibilityLiveRegion="polite">
          {update.isError
            ? `${errorMessage(update.error)} 완료를 다시 눌러 주세요.`
            : tool === "eraser"
              ? "문지르면 붓 그림이 지워져요 (스티커는 눌러서 ×로 지워요)"
              : tool === "brush"
                ? "손가락으로 자유롭게 그려요"
                : "스티커를 누르면 크기를 바꿀 수 있어요 · 두 손가락으로 크기·방향 조절"}
        </Txt>
      )}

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
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: tool === "eraser" }} onPress={() => setTool("eraser")} style={[styles.tool, tool === "eraser" && styles.toolOn]}>
            <Txt size={14} weight={tool === "eraser" ? "black" : "bold"} color={tool === "eraser" ? colors.navy : colors.ink3}>
              지우개
            </Txt>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={editText} style={styles.tool}>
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
        ) : tool === "eraser" ? (
          <View style={styles.brushTray}>
            <View style={styles.brushSection}>
              <Txt size={12} weight="bold" color={colors.ink2} style={{ marginBottom: 8 }}>
                지우개 크기
              </Txt>
              <View style={styles.brushRow}>
                {ERASER_SIZES.map((s) => (
                  <Pressable
                    key={s}
                    accessibilityRole="button"
                    accessibilityLabel={`지우개 크기 ${s}`}
                    accessibilityState={{ selected: eraserSize === s }}
                    onPress={() => setEraserSize(s)}
                    style={[styles.sizeDot, eraserSize === s && styles.sizeDotOn]}
                  >
                    <View style={{ width: s + 6, height: s + 6, borderRadius: 99, borderWidth: 1.5, borderColor: colors.ink2, backgroundColor: colors.white }} />
                  </Pressable>
                ))}
                <View style={{ flex: 1 }} />
                <Pressable accessibilityRole="button" accessibilityLabel="되돌리기" onPress={undo} style={styles.undoBtn}>
                  <Txt size={13} weight="bold" color={colors.oceanBlue}>
                    되돌리기
                  </Txt>
                </Pressable>
              </View>
            </View>
          </View>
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
                <Pressable accessibilityRole="button" accessibilityLabel="되돌리기" onPress={undo} style={styles.undoBtn}>
                  <Txt size={13} weight="bold" color={colors.oceanBlue}>
                    되돌리기
                  </Txt>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </View>
        </>
      )}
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
  finishedBar: { marginTop: "auto", paddingTop: 16, paddingHorizontal: 16, gap: 4, backgroundColor: colors.white, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  finishedSecondary: { flex: 1, height: 52, borderRadius: 10, borderWidth: 1.5, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  finishedPrimary: { flex: 2, height: 52, borderRadius: 10, backgroundColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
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
  sizeBar: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 4, height: 36 },
  sizeBtn: { width: 36, height: 32, borderRadius: 8, borderWidth: 1.5, borderColor: colors.oceanBlue, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  eraserCursor: { borderWidth: 1.5, borderColor: colors.ink2, backgroundColor: "rgba(255,255,255,0.45)" },
  undoBtn: { paddingHorizontal: 14, height: 36, borderRadius: 8, borderWidth: 1.5, borderColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
});
