import { memo, useEffect } from "react";
import { Pressable, View } from "react-native";
import { Image } from "expo-image";
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { SPECIES_ART, isCritterKind } from "../../data/illustrations";
import type { SeaActor } from "./composeSea";

/** Seconds for each half of the depth turn (shrink + fade, then grow back). */
const TURN_S = 0.6;
/** Water haze laid over visitors and far creatures (a tinted copy of the art = desaturate + lighten). */
const HAZE = "#8FB2DA";

type Props = {
  actor: SeaActor;
  /** False pauses all motion (home not focused, sheet fully up, reduce motion). */
  active: boolean;
  /** Reduce-motion: draw a still frame. */
  still?: boolean;
  /** New resident: glow for 1.5 s. */
  glow?: boolean;
  onPress?: (actor: SeaActor) => void;
  label?: string;
};

/**
 * One creature in the home sea.
 *
 * Patrol (cruise / hover / bottom): swim `dx`, then a "depth turn": rise a little, shrink to 66 % and fade to
 * 0.3 over 0.6 s, flip while faintest, then grow back over 0.6 s. No paper-flat rotateY flip.
 * Giants (`pass`) cross the screen once per loop. Hover adds a bob, bottom a small one.
 */
function SeaCreatureBase({ actor, active, still, glow, onPress, label }: Props) {
  const { w, h, dx, duration, phase, pass, behavior, role, layer, count } = actor;
  const p = useSharedValue(((phase % duration) + duration) % duration / duration);
  const bob = useSharedValue(0);
  const halo = useSharedValue(0);

  useEffect(() => {
    if (!active || still) {
      cancelAnimation(p);
      cancelAnimation(bob);
      return;
    }
    // Continue from where the loop is: finish this lap, then repeat full laps.
    const from = p.value % 1;
    p.value = from;
    p.value = withSequence(
      withTiming(1, { duration: (1 - from) * duration * 1000, easing: Easing.linear }),
      withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: duration * 1000, easing: Easing.linear })), -1, false),
    );
    if (behavior !== "cruise" || !pass) {
      const bobMs = behavior === "hover" ? 1800 + ((phase * 131) % 900) : behavior === "bottom" ? 2400 : 2600;
      bob.value = withDelay((phase * 97) % 700, withRepeat(withTiming(1, { duration: bobMs, easing: Easing.inOut(Easing.sin) }), -1, true));
    }
  }, [active, still, p, bob, duration, phase, behavior, pass]);

  useEffect(() => {
    if (!glow) return;
    halo.value = withSequence(withTiming(1, { duration: 300 }), withTiming(1, { duration: 900 }), withTiming(0, { duration: 600 }));
  }, [glow, halo]);

  // Depth-turn keyframes for this loop length.
  const h2 = Math.min(0.12, TURN_S / duration);
  const leg = (1 - 4 * h2) / 2;
  const T = [0, leg, leg + h2, leg + 2 * h2, 2 * leg + 2 * h2, 2 * leg + 3 * h2, 1];
  const s = Math.sign(dx) || 1;
  const X = [0, dx, dx + s * 14, dx, 0, -s * 14, 0];
  const Y = [0, 0, -12, 0, 0, -12, 0];
  const SC = [1, 1, 0.66, 1, 1, 0.66, 1];
  const OP = [1, 1, 0.3, 1, 1, 0.3, 1];
  const flipAt = T[2];
  const flipBack = T[5];
  // Illustrations face left: heading right (dx > 0) needs a mirror.
  const face = dx > 0 ? -1 : 1;
  const bobAmp = behavior === "hover" ? 7 : behavior === "bottom" ? 2 : 4;

  const move = useAnimatedStyle(() => {
    const v = p.value % 1;
    if (pass) {
      return { opacity: 1, transform: [{ translateX: v * dx }, { translateY: -bobAmp * bob.value }, { scaleX: face }] };
    }
    const flip = v < flipAt || v >= flipBack ? 1 : -1;
    const sc = interpolate(v, T, SC);
    return {
      opacity: interpolate(v, T, OP),
      transform: [
        { translateX: interpolate(v, T, X) },
        { translateY: interpolate(v, T, Y) - bobAmp * bob.value },
        { scaleX: sc * face * flip },
        { scaleY: sc },
      ],
    };
  });

  const haloStyle = useAnimatedStyle(() => ({ opacity: halo.value * 0.9, transform: [{ scale: 0.8 + halo.value * 0.5 }] }));

  if (!isCritterKind(actor.art)) return null;
  const source = SPECIES_ART[actor.art];
  const faded = role === "visitor";
  const far = layer === "far";
  // Spec: visitors ~35 % saturation at 60 % opacity, far visitors 45 % opacity + 1 px blur.
  // Residents and the 첫 친구 always stay vivid, even in the far layer (giants like a manta swim far).
  const opacity = faded ? (far ? 0.45 : 0.6) : far ? 0.92 : 1;
  const haze = faded ? 0.62 : 0;
  const blur = faded && far ? 1 : 0;
  // A school is three fish of slightly different size, loosely stacked.
  const fish = count > 1 ? [{ x: 0, y: 0, k: 1 }, { x: w * 0.55, y: h * 0.55, k: 0.85 }, { x: w * 0.2, y: -h * 0.6, k: 0.75 }] : [{ x: 0, y: 0, k: 1 }];

  const body = (
    <View style={{ width: w * (count > 1 ? 1.6 : 1), height: h * (count > 1 ? 1.8 : 1) }}>
      {fish.map((f, i) => (
        <View key={i} style={{ position: "absolute", left: f.x, top: f.y + (count > 1 ? h * 0.6 : 0), width: w * f.k, height: h * f.k }}>
          <Image source={source} style={{ width: "100%", height: "100%" }} contentFit="contain" blurRadius={blur} transition={0} accessible={false} />
          {haze ? (
            <Image
              source={source}
              style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", opacity: haze }}
              contentFit="contain"
              tintColor={HAZE}
              blurRadius={blur}
              transition={0}
              accessible={false}
            />
          ) : null}
        </View>
      ))}
    </View>
  );

  return (
    <Animated.View style={[{ position: "absolute", left: actor.x, top: actor.y }, move]} pointerEvents="box-none">
      {glow ? (
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", left: -w * 0.25, top: -h * 0.4, width: w * 1.5, height: h * 1.8, borderRadius: w, backgroundColor: "rgba(220,240,255,0.55)" }, haloStyle]}
        />
      ) : null}
      <Pressable
        onPress={onPress ? () => onPress(actor) : undefined}
        disabled={!onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={10}
        style={{ opacity }}
      >
        {body}
      </Pressable>
    </Animated.View>
  );
}

export const SeaCreature = memo(SeaCreatureBase);
