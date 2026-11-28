import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import Svg, { Defs, LinearGradient, Stop, Rect, Path, Circle, Ellipse } from "react-native-svg";
import { Critter } from "../../components/Critter";
import { STICKER_ART } from "../../data/stickers";
import type { PlacedSticker } from "../log/logStore";

/** Drawing area of a picture-diary page, in its own 338×218 coordinate space. */
export const DRAW_W = 338;
export const DRAW_H = 218;
export const STICKER_BASE = 100;
export const CRITTER_BASE = { w: 120, h: 50 };

export function StickerArt({ item }: { item: PlacedSticker }) {
  if (item.type === "sticker") {
    return <Image source={STICKER_ART[item.kind]} style={{ width: STICKER_BASE, height: STICKER_BASE }} contentFit="contain" />;
  }
  return (
    <View style={[styles.critter, item.flip && { transform: [{ scaleX: -1 }] }]}>
      <Critter kind={item.kind} width={CRITTER_BASE.w} height={CRITTER_BASE.h} />
    </View>
  );
}

export const itemSize = (item: PlacedSticker) =>
  item.type === "sticker" ? { w: STICKER_BASE, h: STICKER_BASE } : { w: CRITTER_BASE.w + 12, h: CRITTER_BASE.h + 12 };

/** Ocean-themed background for the diary drawing area. */
function OceanBackground({ width, height }: { width: number; height: number }) {
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#E8F4FD" />
          <Stop offset="0.4" stopColor="#C4E0F9" />
          <Stop offset="0.65" stopColor="#91C8EE" />
          <Stop offset="1" stopColor="#5BA3D9" />
        </LinearGradient>
        <LinearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#5BA3D9" />
          <Stop offset="0.5" stopColor="#3B7FC4" />
          <Stop offset="1" stopColor="#2563A0" />
        </LinearGradient>
      </Defs>
      {/* Sky */}
      <Rect x="0" y="0" width={width} height={height * 0.45} fill="url(#sky)" />
      {/* Sea */}
      <Rect x="0" y={height * 0.45} width={width} height={height * 0.55} fill="url(#sea)" />
      {/* Waves */}
      <Path
        d={`M0 ${height * 0.42} Q${width * 0.15} ${height * 0.38} ${width * 0.3} ${height * 0.43} Q${width * 0.5} ${height * 0.48} ${width * 0.7} ${height * 0.42} Q${width * 0.85} ${height * 0.38} ${width} ${height * 0.44} L${width} ${height * 0.5} L0 ${height * 0.5} Z`}
        fill="#5BA3D9"
        opacity={0.6}
      />
      {/* Bubbles */}
      <Circle cx={width * 0.2} cy={height * 0.7} r={3} fill="#FFFFFF" opacity={0.2} />
      <Circle cx={width * 0.6} cy={height * 0.8} r={2} fill="#FFFFFF" opacity={0.15} />
      <Circle cx={width * 0.8} cy={height * 0.65} r={2.5} fill="#FFFFFF" opacity={0.18} />
      {/* Sandy bottom */}
      <Ellipse cx={width * 0.5} cy={height + 20} rx={width * 0.7} ry={40} fill="#D4B896" opacity={0.15} />
    </Svg>
  );
}

/** Read-only render used in the log detail page. `scale` maps drawing space to screen points. */
export function DiaryCanvas({ layout, scale = 1, background = "ocean" }: { layout: PlacedSticker[]; scale?: number; background?: string }) {
  return (
    <View style={{ width: DRAW_W * scale, height: DRAW_H * scale, overflow: "hidden", backgroundColor: background === "ocean" ? "#E8F4FD" : background }}>
      <View style={{ width: DRAW_W, height: DRAW_H, transform: [{ scale }], transformOrigin: "top left" }}>
        {background === "ocean" ? <OceanBackground width={DRAW_W} height={DRAW_H} /> : null}
        {layout.filter((it) => it.type !== "brush").map((it) => {
          const { w, h } = itemSize(it);
          return (
            <View
              key={it.id}
              style={{ position: "absolute", left: it.x, top: it.y, width: w, height: h, transform: [{ rotate: `${it.rot}deg` }, { scale: it.scale }] }}
            >
              <StickerArt item={it} />
            </View>
          );
        })}
        {layout.some((it) => it.type === "brush") && (
          <Svg style={StyleSheet.absoluteFill} viewBox={`0 0 ${DRAW_W} ${DRAW_H}`}>
            {layout
              .filter((it): it is import("../log/logStore").BrushStroke => it.type === "brush")
              .map((it) => (
                <Path key={it.id} d={it.path} stroke={it.color} strokeWidth={it.strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
              ))}
          </Svg>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // White die-cut edge around "my species" stickers so they read like the crayon set.
  critter: {
    padding: 6,
    shadowColor: "#1C1C1E",
    shadowOpacity: 0.22,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 2 },
  },
});
