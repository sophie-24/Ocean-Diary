import { useState } from "react";
import { View } from "react-native";
import Svg, { Defs, LinearGradient, Line, Path, Stop } from "react-native-svg";
import { Txt } from "../../components/ui/Txt";
import { colors } from "../../theme/tokens";

/** Compact profile as saved in `details.profile` (see import/index.ts compactProfile). */
export type CompactProfile = { step: number; dm: number[] };

export function readProfile(v: unknown): CompactProfile | undefined {
  if (!v || typeof v !== "object") return undefined;
  const p = v as Partial<CompactProfile>;
  return typeof p.step === "number" && Array.isArray(p.dm) && p.dm.length > 1 && p.dm.every((x) => typeof x === "number") ? (p as CompactProfile) : undefined;
}

/**
 * Depth-over-time line, surface at the top. `compact` = small preview without labels (import list).
 * Draws from the downsampled profile, so it is a shape, not a precise chart.
 */
export function DepthProfile({ profile, height = 96, compact = false }: { profile: CompactProfile; height?: number; compact?: boolean }) {
  const [width, setWidth] = useState(0);
  const maxDm = Math.max(1, ...profile.dm);
  const n = profile.dm.length;
  const padT = 4;
  const usableH = height - padT - 2;
  const pts = profile.dm.map((d, i) => [(i / (n - 1)) * width, padT + (d / maxDm) * usableH] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${width},${padT} L0,${padT} Z`;
  const minutes = Math.round(((n - 1) * profile.step) / 60);
  const label = `수심 그래프, 최대 ${(maxDm / 10).toFixed(1)}m, ${minutes}분`;
  return (
    <View accessible accessibilityLabel={label} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {width > 0 ? (
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="depthFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.oceanBlue} stopOpacity={0.05} />
            <Stop offset="1" stopColor={colors.oceanBlue} stopOpacity={0.28} />
          </LinearGradient>
        </Defs>
        <Line x1={0} y1={padT} x2={width} y2={padT} stroke={colors.line} strokeWidth={1} />
        <Path d={area} fill="url(#depthFill)" />
        <Path d={line} fill="none" stroke={colors.oceanBlue} strokeWidth={compact ? 1.5 : 2} strokeLinejoin="round" />
      </Svg>
      ) : (
        <View style={{ height }} />
      )}
      {compact ? null : (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 4 }}>
          <Txt size={11} color={colors.ink3}>0분</Txt>
          <Txt size={11} weight="bold" color={colors.ink2}>{`최대 ${(maxDm / 10).toFixed(1)}m`}</Txt>
          <Txt size={11} color={colors.ink3}>{`${minutes}분`}</Txt>
        </View>
      )}
    </View>
  );
}
