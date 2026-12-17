import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { Critter } from "../../components/Critter";
import { Txt } from "../../components/ui/Txt";
import { SPECIES, SPECIES_BY_NO } from "../../data/species";
import { colors } from "../../theme/tokens";
import { composeSea, seaDay } from "../sea/composeSea";
import { SEA_STAGE, SeaView } from "../sea/SeaView";
import { STARTER_CANDIDATES } from "../sea/starterStore";

/**
 * Onboarding "나의 바다" step (mockup 3-1): the same full sea as home, every creature still a faded visitor.
 * The diver picks one of three first friends; it lights up and swims to the front. No skip.
 * The first friend is not counted in 도감.
 */
export function StarterStep({ initial, onBack, onDone }: { initial: string | null; onBack?: () => void; onDone: (no: string) => void }) {
  const [picked, setPicked] = useState<string | null>(initial);
  const sea = useMemo(
    () => composeSea({ catalog: SPECIES, collection: null, starterNo: picked, country: picked ? null : "필리핀", day: seaDay(), stage: SEA_STAGE }),
    [picked],
  );
  const pickedName = picked ? SPECIES_BY_NO[picked]?.nameKo : null;

  return (
    <View style={StyleSheet.absoluteFill}>
      <SeaView actors={sea.actors} active />
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]} pointerEvents="box-none">
        <Animated.View entering={FadeIn.duration(300)} style={styles.top} pointerEvents="none">
          <Txt size={12} weight="medium" color={colors.white}>
            나의 바다
          </Txt>
          <Txt size={22} weight="bold" color={colors.white}>
            {pickedName ? `${pickedName}${withParticle(pickedName)} 함께 시작해요` : "첫 바다 친구를 골라 주세요"}
          </Txt>
        </Animated.View>

        <Animated.View entering={FadeInDown.duration(260)} style={styles.card}>
          <Txt size={14} color={colors.ink2} style={{ lineHeight: 21 }}>
            흐린 친구들은 아직 만나지 않은 손님이에요. 다이빙을 기록하면 만난 생물이 선명한 주민이 돼요.
          </Txt>
          <View style={styles.choices} accessibilityRole="radiogroup">
            {STARTER_CANDIDATES.map((no) => {
              const s = SPECIES_BY_NO[no];
              if (!s?.art) return null;
              const on = picked === no;
              return (
                <Pressable
                  key={no}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={s.nameKo}
                  onPress={() => setPicked(no)}
                  style={[styles.choice, on && styles.choiceOn]}
                >
                  <Critter kind={s.art} width={84} height={52} />
                  <Txt size={13} weight={on ? "bold" : "medium"} color={on ? colors.oceanBlue : colors.navy} numberOfLines={1}>
                    {s.nameKo}
                  </Txt>
                </Pressable>
              );
            })}
          </View>
          <Txt size={11} color={colors.ink3}>
            첫 친구는 도감 수집 수에 들어가지 않아요.
          </Txt>
          <View style={styles.footer}>
            {onBack ? (
              <Pressable accessibilityRole="button" accessibilityLabel="이전 단계" onPress={onBack} style={[styles.btn, styles.btnGhost]}>
                <Txt size={15} weight="extraBold" color={colors.navy}>
                  이전
                </Txt>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !picked }}
              disabled={!picked}
              onPress={() => picked && onDone(picked)}
              style={[styles.btn, styles.btnPrimary, !picked && { opacity: 0.4 }]}
            >
              <Txt size={15} weight="black" color={colors.white}>
                이 친구와 시작하기
              </Txt>
            </Pressable>
          </View>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

/** 와/과 by the last syllable's final consonant. */
function withParticle(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? "과" : "와";
}

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: "space-between", paddingHorizontal: 16 },
  top: { paddingTop: 16, paddingHorizontal: 4, gap: 4 },
  card: { marginBottom: 12, padding: 20, borderRadius: 16, backgroundColor: colors.white, gap: 14 },
  choices: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 10, borderRadius: 12, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.ghostBg },
  choiceOn: { borderColor: colors.oceanBlue, backgroundColor: colors.sky },
  footer: { flexDirection: "row", gap: 10 },
  btn: { flex: 1, paddingVertical: 14, borderRadius: 10, alignItems: "center" },
  btnPrimary: { backgroundColor: colors.oceanBlue },
  btnGhost: { backgroundColor: colors.ghostBg, borderWidth: 1, borderColor: colors.line },
});
