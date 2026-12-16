import { memo, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { SPECIES_ART, type CritterKind } from "../../data/illustrations";
import { Particle } from "./TankParts";

/**
 * Blue-water backdrop for the home sea (mockup 2-1): open-water gradient, soft light shafts, drifting
 * particles and the default reef (not counted in 도감): a blurred back row and a crisp front row of
 * corals, sponge, anemone, clam and a sea star. Authored on a 390-wide stage of height `h`.
 */
type Piece = { kind: CritterKind; x: number; y: number; w: number; back?: boolean; sway?: boolean; rot?: number };

/** y is the piece's bottom edge as a fraction of the stage height. */
const REEF: Piece[] = [
  { kind: "tablecoral", x: -30, y: 0.86, w: 170, back: true },
  { kind: "staghorncoral", x: 250, y: 0.84, w: 150, back: true },
  { kind: "leathercoral", x: 130, y: 0.86, w: 90, back: true },
  { kind: "seafan", x: -20, y: 0.93, w: 130, sway: true },
  { kind: "barrelsponge", x: 10, y: 0.97, w: 80 },
  { kind: "braincoral", x: 105, y: 0.99, w: 100 },
  { kind: "bubbletipanemone", x: 250, y: 0.97, w: 110, sway: true },
  { kind: "giantclam", x: 200, y: 1.0, w: 66 },
  { kind: "blueseastar", x: 340, y: 1.0, w: 40, rot: 18 },
];

function Sway({ children, active, delay }: { children: React.ReactNode; active: boolean; delay: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      cancelAnimation(t);
      return;
    }
    t.value = withRepeat(withTiming(1, { duration: 3500 + delay, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [active, t, delay]);
  const st = useAnimatedStyle(() => ({ transform: [{ skewX: `${-2.5 + 5 * t.value}deg` }] }));
  return <Animated.View style={st}>{children}</Animated.View>;
}

function Rays({ h, active }: { h: number; active: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      cancelAnimation(t);
      return;
    }
    t.value = withRepeat(withTiming(1, { duration: 4500, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [active, t]);
  const st = useAnimatedStyle(() => ({ opacity: 0.45 + 0.55 * t.value }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, st]}>
      <Svg width={390} height={h}>
        <Path d={`M120 -10 L210 -10 L${300} ${h * 0.82} L${200} ${h * 0.82} Z`} fill="#E1F0FF" opacity={0.1} />
        <Path d={`M222 -10 L268 -10 L${360} ${h * 0.75} L${300} ${h * 0.75} Z`} fill="#E1F0FF" opacity={0.08} />
        <Path d={`M22 -10 L60 -10 L${130} ${h * 0.7} L${80} ${h * 0.7} Z`} fill="#E1F0FF" opacity={0.07} />
      </Svg>
    </Animated.View>
  );
}

function BlueWaterSceneBase({ h, active }: { h: number; active: boolean }) {
  const particles = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        x: (i * 61 + 17) % 390,
        y: 90 + ((i * 97) % Math.max(200, h * 0.6)),
        size: 1.5 + (i % 3) * 0.6,
        dur: (12 + (i % 5) * 3) * 1000,
        delay: i * 450,
      })),
    [h],
  );
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: 390, height: h }}>
      <Svg width={390} height={h}>
        <Defs>
          <LinearGradient id="bwWater" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#5B92CF" />
            <Stop offset="0.22" stopColor="#2C66B0" />
            <Stop offset="0.55" stopColor="#1D4F96" />
            <Stop offset="1" stopColor="#0B2D62" />
          </LinearGradient>
          <RadialGradient id="bwGlow" cx="0.4" cy="0" r="0.6">
            <Stop offset="0" stopColor="#DCF0FF" stopOpacity="0.4" />
            <Stop offset="1" stopColor="#DCF0FF" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="bwSand" cx="0.5" cy="0" r="0.9">
            <Stop offset="0" stopColor="#6E8DAA" />
            <Stop offset="0.7" stopColor="#3F6286" />
            <Stop offset="1" stopColor="#2D4C70" />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={390} height={h} fill="url(#bwWater)" />
        <Rect x={0} y={0} width={390} height={h * 0.35} fill="url(#bwGlow)" />
        {/* Sand floor */}
        <Path d={`M-40 ${h * 0.9} Q195 ${h * 0.84} 430 ${h * 0.9} L430 ${h + 2} L-40 ${h + 2} Z`} fill="url(#bwSand)" />
        <Ellipse cx={195} cy={h * 0.985} rx={240} ry={18} fill="#0B2D62" opacity={0.25} />
      </Svg>
      <Rays h={h} active={active} />

      {REEF.map((p, i) => {
        const height = p.w * 0.85;
        const art = (
          <Image
            source={SPECIES_ART[p.kind]}
            style={{ width: p.w, height }}
            contentFit="contain"
            contentPosition="bottom"
            blurRadius={p.back ? 1 : 0}
            transition={0}
            accessible={false}
          />
        );
        return (
          <View
            key={p.kind}
            style={{
              position: "absolute",
              left: p.x,
              top: h * p.y - height,
              opacity: p.back ? 0.55 : 1,
              transform: p.rot ? [{ rotate: `${p.rot}deg` }] : undefined,
            }}
          >
            {p.sway ? (
              <Sway active={active} delay={i * 400}>
                {art}
              </Sway>
            ) : (
              art
            )}
            {p.back ? (
              // Distance: darken and cool the back row.
              <Image
                source={SPECIES_ART[p.kind]}
                style={{ position: "absolute", left: 0, top: 0, width: p.w, height, opacity: 0.55 }}
                contentFit="contain"
                contentPosition="bottom"
                tintColor="#1D4F96"
                blurRadius={1}
                transition={0}
                accessible={false}
              />
            ) : null}
          </View>
        );
      })}

      {active ? particles.map((pt, i) => <Particle key={i} {...pt} />) : null}
    </View>
  );
}

export const BlueWaterScene = memo(BlueWaterSceneBase);
