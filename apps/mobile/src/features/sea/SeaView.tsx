import { memo, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { SPECIES_BY_NO } from "../../data/species";
import { BlueWaterScene } from "./BlueWaterScene";
import { SeaCreature } from "./SeaCreature";
import type { SeaActor } from "./composeSea";

/** Stage the sea is authored on; scaled to the screen width and anchored to the bottom. */
export const SEA_STAGE = { w: 390, h: 700 };

/** 자리돔 school around the reef: uncounted extras that keep a brand-new sea lively. */
const EXTRAS: SeaActor[] = [
  [118, 0.8, 24, 9],
  [140, 0.82, 20, 9],
  [160, 0.795, 24, 9],
  [132, 0.775, 18, 10],
  [176, 0.83, 20, 9],
  [150, 0.845, 18, 10],
].map(([x, y, w, dur], i) => ({
  id: `extra:${i}`,
  no: "199",
  art: "duskydamselfish",
  role: "resident",
  layer: "near",
  behavior: "hover",
  w,
  h: Math.round(w * 0.5),
  x,
  y: Math.round(SEA_STAGE.h * y),
  dx: (i % 2 ? -1 : 1) * 24,
  duration: dur,
  phase: i * 1.3,
  pass: false,
  count: 1,
}));

type Props = {
  actors: SeaActor[];
  /** Pauses every animation (screen hidden, sheet fully up). */
  active: boolean;
  onPressActor?: (actor: SeaActor) => void;
  /** Actor ids to glow (new residents). */
  glowIds?: ReadonlySet<string>;
};

const roleLabel = { resident: "주민", visitor: "아직 못 만난 손님", starter: "첫 친구" } as const;

function SeaViewBase({ actors, active, onPressActor, glowIds }: Props) {
  const [box, setBox] = useState({ w: 390, h: 700 });
  const reduced = useReducedMotion();
  const scale = box.w / SEA_STAGE.w;
  // Fill the height: the stage grows downward from the top so the reef always sits at the bottom.
  const stageH = Math.max(SEA_STAGE.h, Math.round(box.h / scale));
  const moving = active && !reduced;
  const shift = stageH - SEA_STAGE.h;

  const cast = useMemo(() => actors.map((a) => ({ ...a, y: a.y + shift })), [actors, shift]);
  const extras = useMemo(() => EXTRAS.map((a) => ({ ...a, y: a.y + shift })), [shift]);

  return (
    <View style={styles.root} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <View
        style={{
          position: "absolute",
          left: (box.w - SEA_STAGE.w) / 2,
          // Scale is applied around the centre; anchor the stage's bottom to the view's bottom.
          top: box.h - (stageH * scale) / 2 - stageH / 2,
          width: SEA_STAGE.w,
          height: stageH,
          transform: [{ scale }],
        }}
      >
        <BlueWaterScene h={stageH} active={moving} />
        {cast.map((a) => (
          <SeaCreature
            key={a.id}
            actor={a}
            active={moving}
            still={reduced}
            glow={glowIds?.has(a.id)}
            onPress={onPressActor}
            label={`${SPECIES_BY_NO[a.no]?.nameKo ?? "바다 친구"}, ${roleLabel[a.role]}`}
          />
        ))}
        {extras.map((a) => (
          <SeaCreature key={a.id} actor={a} active={moving} still={reduced} />
        ))}
      </View>
    </View>
  );
}

export const SeaView = memo(SeaViewBase);

const styles = StyleSheet.create({
  root: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, backgroundColor: "#0B2D62", overflow: "hidden" },
});
