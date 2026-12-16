import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import Animated, { FadeIn, FadeInDown, FadeOut } from "react-native-reanimated";
import { CloseIcon } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { SPECIES_BY_NO } from "../../data/species";
import { colors } from "../../theme/tokens";
import { useSpeciesEncounters, type CollectionMark } from "../../api/queries";
import { track } from "../../lib/analytics";
import type { SeaActor } from "./composeSea";
import { SOUND_LABEL, type SeaSoundChoice } from "./oceanSound";
import { fmtKoDate, whereToMeet } from "./useSea";

/** Tap card: resident → name plate, visitor → where to meet it, starter → plate with a 첫 친구 badge. */
export function CreatureCard({ actor, mark, onClose, bottom }: { actor: SeaActor; mark?: CollectionMark; onClose: () => void; bottom: number }) {
  const router = useRouter();
  const s = SPECIES_BY_NO[actor.no];
  if (!s) return null;
  const open = (no: string) => router.push({ pathname: "/species/[no]", params: { no } });

  return (
    <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(150)} style={[styles.card, { bottom }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="카드 닫기" onPress={onClose} style={styles.close} hitSlop={6}>
        <CloseIcon size={14} color={colors.white} />
      </Pressable>
      <View style={styles.titleRow}>
        <Txt size={17} weight="bold" color={colors.white} style={{ flexShrink: 1 }}>
          {s.nameKo}
        </Txt>
        {actor.role === "visitor" ? (
          <View style={[styles.badge, styles.badgeDashed]}>
            <Txt size={11} color={colors.darkInkSoft}>
              아직 못 만난 손님
            </Txt>
          </View>
        ) : actor.role === "starter" ? (
          <View style={[styles.badge, { backgroundColor: colors.oceanBlue }]}>
            <Txt size={11} weight="bold" color={colors.white}>
              첫 친구
            </Txt>
          </View>
        ) : null}
      </View>
      <Txt size={12} color={colors.darkInkSoft}>
        {s.nameEn}
      </Txt>
      {actor.role === "visitor" ? <VisitorBody no={actor.no} onOpenSpecies={open} /> : <ResidentBody no={actor.no} mark={mark} starter={actor.role === "starter"} onOpenSpecies={open} />}
    </Animated.View>
  );
}

function ResidentBody({ no, mark, starter, onOpenSpecies }: { no: string; mark?: CollectionMark; starter: boolean; onOpenSpecies: (no: string) => void }) {
  const encounters = useSpeciesEncounters(mark?.speciesId);
  const firstPlace = encounters.data?.[0]?.region;
  return (
    <>
      {mark ? (
        <View style={styles.facts}>
          <View style={styles.fact}>
            <Txt size={11} color={colors.darkInkSoft}>
              처음 만난 날
            </Txt>
            <Txt size={14} weight="bold" color={colors.white}>
              {fmtKoDate(mark.firstSeen)}
            </Txt>
            {firstPlace ? (
              <Txt size={12} color={colors.darkInkSoft} numberOfLines={1}>
                {firstPlace}
              </Txt>
            ) : null}
          </View>
          <View style={[styles.fact, { flex: 0, minWidth: 84 }]}>
            <Txt size={11} color={colors.darkInkSoft}>
              만난 횟수
            </Txt>
            <Txt size={14} weight="bold" color={colors.white}>
              {mark.count}회
            </Txt>
          </View>
        </View>
      ) : starter ? (
        <Txt size={13} color={colors.darkInkSoft} style={{ lineHeight: 20 }}>
          처음 고른 바다 친구예요. 도감 수에는 들어가지 않아요. 다이빙에서 직접 만나면 도감에도 기록돼요.
        </Txt>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => onOpenSpecies(no)} style={styles.cta}>
        <Txt size={13} weight="bold" color={colors.white}>
          도감에서 보기
        </Txt>
      </Pressable>
    </>
  );
}

function VisitorBody({ no, onOpenSpecies }: { no: string; onOpenSpecies: (no: string) => void }) {
  const router = useRouter();
  const { line, site } = whereToMeet(no);
  return (
    <>
      <Txt size={13} color={colors.darkInkSoft} style={{ lineHeight: 20 }}>
        {line ? `${line} 만나면 이 바다의 주민이 돼요.` : "다이빙에서 만나면 이 바다의 주민이 돼요."}
      </Txt>
      <View style={{ flexDirection: "row", gap: 8, alignSelf: "stretch" }}>
        {site ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              track("sea_visitor_site_click", { species_no: no, site_no: site.no });
              router.push({ pathname: "/site/[no]", params: { no: site.no } });
            }}
            style={[styles.cta, { flex: 1 }]}
          >
            <Txt size={13} weight="bold" color={colors.white} numberOfLines={1}>
              {site.nameKo} 보기
            </Txt>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => onOpenSpecies(no)} style={[styles.ghostBtn, !site && { flex: 1 }]}>
          <Txt size={13} weight="bold" color={colors.white}>
            도감
          </Txt>
        </Pressable>
      </View>
    </>
  );
}

const SOUND_OPTIONS: SeaSoundChoice[] = ["scuba", "bubbles", "off"];

/** Small sound pill, bottom-right above the sheet. Opens a 3-item menu; sound starts only on a pick. */
export function SoundPill({ choice, onPick, bottom }: { choice: SeaSoundChoice; onPick: (c: SeaSoundChoice) => void; bottom: number }) {
  const [open, setOpen] = useState(false);
  const on = choice !== "off";
  return (
    <View style={[styles.pillWrap, { bottom }]} pointerEvents="box-none">
      {open ? (
        <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(120)} style={styles.menu} accessibilityRole="menu">
          {SOUND_OPTIONS.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: c === choice }}
              onPress={() => {
                setOpen(false);
                if (c !== choice) {
                  onPick(c);
                  track("sea_sound_set", { track: c });
                }
              }}
              style={[styles.menuItem, c === choice && styles.menuItemOn]}
            >
              <Txt size={13} weight={c === choice ? "bold" : "regular"} color={c === choice ? colors.navy : colors.white}>
                {SOUND_LABEL[c]}
              </Txt>
            </Pressable>
          ))}
        </Animated.View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`바다 소리 · ${SOUND_LABEL[choice]}. 눌러서 바꾸기`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={[styles.pill, on && styles.pillOn]}
        hitSlop={8}
      >
        <View style={[styles.dot, { backgroundColor: on ? colors.oceanBlue : "rgba(255,255,255,0.5)" }]} />
        <Txt size={12} weight="bold" color={on ? colors.navy : colors.white}>
          {on ? (choice === "scuba" ? "스쿠버" : "물방울") : "소리"}
        </Txt>
      </Pressable>
    </View>
  );
}

export function SeaToast({ text, bottom }: { text: string; bottom: number }) {
  return (
    <Animated.View entering={FadeInDown.duration(250)} exiting={FadeOut.duration(250)} style={[styles.toast, { bottom }]} pointerEvents="none" accessibilityLiveRegion="polite">
      <Txt size={13} weight="bold" color={colors.white}>
        {text}
      </Txt>
    </Animated.View>
  );
}

const glass = { backgroundColor: "rgba(8,24,58,0.82)", borderWidth: 1, borderColor: "rgba(169,210,255,0.35)" };

const styles = StyleSheet.create({
  card: { position: "absolute", left: 16, right: 16, borderRadius: 12, paddingTop: 14, paddingBottom: 14, paddingHorizontal: 16, gap: 8, ...glass },
  close: { position: "absolute", right: 8, top: 8, width: 32, height: 32, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center", zIndex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 36 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  badgeDashed: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.darkInkSoft },
  facts: { flexDirection: "row", gap: 8 },
  fact: { flex: 1, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: "rgba(169,210,255,0.14)" },
  cta: { height: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.oceanBlue, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  ghostBtn: { height: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: "rgba(169,210,255,0.5)", alignItems: "center", justifyContent: "center" },
  pillWrap: { position: "absolute", right: 16, alignItems: "flex-end", gap: 8 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999, ...glass, backgroundColor: "rgba(8,24,58,0.55)" },
  pillOn: { backgroundColor: "rgba(255,255,255,0.92)" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  menu: { borderRadius: 12, padding: 4, minWidth: 140, ...glass },
  menuItem: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8 },
  menuItemOn: { backgroundColor: "rgba(255,255,255,0.92)" },
  toast: { position: "absolute", alignSelf: "center", paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, ...glass },
});
