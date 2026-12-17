import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { setAudioModeAsync, useAudioPlayer, type AudioPlayer } from "expo-audio";

/**
 * Ambient sea sound for 나의 바다. Off by default; the diver's choice (스쿠버 / 물방울 / 끄기) is remembered.
 * Nothing plays until the diver picks a track. Both tracks are pre-cut to loop seamlessly.
 */
export type OceanTrack = "bubbles" | "scuba";
export type SeaSoundChoice = OceanTrack | "off";

const SOURCES: Record<OceanTrack, number> = {
  bubbles: require("../../../assets/sounds/bubbles.m4a"),
  scuba: require("../../../assets/sounds/scuba.m4a"),
};

export const SOUND_LABEL: Record<SeaSoundChoice, string> = { scuba: "스쿠버 호흡음", bubbles: "물방울 소리", off: "끄기" };

const KEY = "mola:sea-sound";
// The loops are mastered quiet (about -26 dB average), so play them at full player volume.
const VOLUME = 1;
const FADE_MS = 500;

let choice: SeaSoundChoice = "off";
/** Last track that was on, so the old tanks' on/off toggle can bring it back. */
let lastTrack: OceanTrack = "bubbles";
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const parse = (v: string | null): SeaSoundChoice => (v === "scuba" || v === "bubbles" ? v : "off");

void AsyncStorage.getItem(KEY)
  .then((v) => {
    // Older builds stored "on"/"off". "on" maps to off: sound starts only after an explicit pick.
    choice = parse(v);
    if (choice !== "off") lastTrack = choice;
    loaded = true;
    emit();
  })
  .catch(() => {
    loaded = true;
    emit();
  });

export const oceanSound = {
  get: (): SeaSoundChoice => (loaded ? choice : "off"),
  set(next: SeaSoundChoice) {
    choice = next;
    loaded = true;
    if (next !== "off") lastTrack = next;
    void AsyncStorage.setItem(KEY, next).catch(() => undefined);
    emit();
  },
  toggle() {
    oceanSound.set(choice === "off" ? lastTrack : "off");
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

let modeReady: Promise<void> | null = null;
/**
 * The diver picked a sound on purpose, so it must play even with the iPhone's silent switch on
 * (most phones are on silent; with playsInSilentMode false iOS muted it completely, which is why
 * the pill looked broken). It still mixes with the diver's own music instead of stopping it.
 * Awaited before play() so the first play already uses this session.
 */
function ensureAudioMode(): Promise<void> {
  modeReady ??= setAudioModeAsync({ playsInSilentMode: true, interruptionMode: "mixWithOthers", shouldPlayInBackground: false }).catch(() => {
    modeReady = null;
  });
  return modeReady;
}

/** Plays `player` (with a short fade-in) while `shouldPlay` and the app is in the foreground. */
function useFadePlayer(player: AudioPlayer, shouldPlay: boolean) {
  const fade = useRef<ReturnType<typeof setInterval> | null>(null);
  const appActive = useRef(AppState.currentState === "active");

  useEffect(() => {
    player.loop = true;
  }, [player]);

  useEffect(() => {
    let cancelled = false;
    const apply = async () => {
      if (fade.current) clearInterval(fade.current);
      if (shouldPlay && appActive.current) {
        await ensureAudioMode();
        if (cancelled || !appActive.current) return;
        player.volume = 0;
        player.play();
        const started = Date.now();
        fade.current = setInterval(() => {
          const t = Math.min(1, (Date.now() - started) / FADE_MS);
          player.volume = VOLUME * t;
          if (t >= 1 && fade.current) clearInterval(fade.current);
        }, 60);
      } else {
        player.pause();
      }
    };
    void apply();
    const sub = AppState.addEventListener("change", (s) => {
      appActive.current = s === "active";
      void apply();
    });
    return () => {
      cancelled = true;
      sub.remove();
      if (fade.current) clearInterval(fade.current);
    };
  }, [shouldPlay, player]);
}

export function useSeaSoundChoice(): SeaSoundChoice {
  return useSyncExternalStore(oceanSound.subscribe, oceanSound.get, oceanSound.get);
}

/** Home sea: plays the chosen track while `active` (home focused, sheet not fully up). */
export function useSeaSound(active: boolean) {
  const current = useSeaSoundChoice();
  const focused = useIsFocused();
  const scuba = useAudioPlayer(SOURCES.scuba);
  const bubbles = useAudioPlayer(SOURCES.bubbles);
  useFadePlayer(scuba, current === "scuba" && focused && active);
  useFadePlayer(bubbles, current === "bubbles" && focused && active);
  return { choice: current, set: oceanSound.set };
}

/** Old tanks (Phase 2, entry points hidden): plays `track` while any sound is on and the screen is focused. */
export function useOceanSound(track: OceanTrack) {
  const current = useSeaSoundChoice();
  const focused = useIsFocused();
  const player = useAudioPlayer(SOURCES[track]);
  const on = current !== "off";
  useFadePlayer(player, on && focused);
  return { on, toggle: oceanSound.toggle };
}
