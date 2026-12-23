import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ApiSpecies } from "../../api/types";
import type { Candidate, Organism, PickedPhoto, SaveResult } from "../../api/discover";
import { localDate } from "../../api/discover";
import type { DiveLog } from "../log/logStore";
import { forgetKeptPhotos, forgetPhoto } from "./photoKeep";

/**
 * Shared state for the 발견 flow (select → analyzing → result → collected), one photo at a time.
 * Kept outside React so tab and stack screens can both read it without a provider, and saved to
 * the device so an interrupted session (app closed, phone locked) can pick up where it stopped.
 */
export type PhotoWork = {
  /** Idempotency keys stay with the photo so a retry never double-uploads or double-saves. */
  intentKey: string;
  identifyKey: string;
  saveKey: string;
  mediaId?: string;
  jobId?: string;
  candidates?: Candidate[];
  /** Every animal the AI found in this photo (missing on sessions saved by an older app). */
  organisms?: Organism[];
  /** Index into `organisms` the diver is confirming now (several animals in one photo). */
  org?: number;
  /** Per organism index: what the diver decided ("skipped" = not recorded). */
  orgDone?: Record<number, SavedFriend | "skipped">;
  /** First friend recorded from this photo; `extra` holds the others when it had several. */
  saved?: SavedFriend;
  extra?: SavedFriend[];
  skipped?: boolean;
  /** This photo's choice on its result slide: index into `candidates`, or a species found by name. */
  picked?: number;
  manual?: ApiSpecies | null;
  /** Timing for the admin log (ms since epoch): first time the diver saw this photo's slide, and when its result showed. */
  seenAt?: number;
  shownAt?: number;
};

export type SavedFriend = SaveResult & { species: ApiSpecies | null };

/** Per shooting date: the dive log the diver picked, or null for "don't link". */
export type LogChoice = Record<string, string | null>;

type DiscoverState = {
  photos: PickedPhoto[];
  selected: string[];
  /** Index into `selected` of the photo being analysed / confirmed. */
  current: number;
  pickedCandidate: number;
  /** Species chosen by name when the AI list missed. */
  manual: ApiSpecies | null;
  work: Record<string, PhotoWork>;
  logChoice: LogChoice;
  /** Who this session belongs to; a different account never sees it. */
  owner: string | null;
  /**
   * Where the run was started: the 발견 tab, or a pushed picker (from a log screen). The flow
   * always occupies one screen above its picker, so finishing pops back to exactly where it began.
   */
  origin: "tab" | "stack";
};

const STORAGE_KEY = "ocean-diary:discover:v1";
const initial: DiscoverState = { photos: [], selected: [], current: 0, pickedCandidate: 0, manual: null, work: {}, logChoice: {}, owner: null, origin: "tab" };
let state: DiscoverState = initial;
let hydratedFor: string | null = null;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function persist() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // Only a started 친구 찾기 run is kept for resuming. Photos that were just picked (never
    // analysed) leave no record: next time the diver starts from an empty picker.
    const done = state.photos.length === 0 || Object.keys(state.work).length === 0;
    const write = done ? AsyncStorage.removeItem(STORAGE_KEY) : AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    void write.catch(() => undefined);
  }, 300);
}

const emit = () => {
  listeners.forEach((l) => l());
  persist();
};

const isOpen = (w: PhotoWork | undefined) => !w || (!w.saved && !w.skipped);

export const discoverStore = {
  get: () => state,
  set(patch: Partial<DiscoverState>) {
    state = { ...state, ...patch };
    emit();
  },
  /** Load the saved session for this account (once per account). */
  async hydrate(owner: string) {
    if (hydratedFor === owner) return;
    hydratedFor = owner;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const saved = raw ? (JSON.parse(raw) as DiscoverState) : null;
      if (saved && saved.owner === owner && Array.isArray(saved.photos) && saved.work && Object.keys(saved.work).length > 0) {
        state = { ...initial, ...saved, manual: null, pickedCandidate: 0 };
      } else {
        state = { ...initial, owner };
        if (saved) forgetKeptPhotos();
      }
    } catch {
      state = { ...initial, owner };
    }
    listeners.forEach((l) => l());
  },
  /** Throw the session away (finished, "새로 시작", or signed out). */
  reset(clearOwner = false) {
    state = { ...initial, owner: clearOwner ? null : state.owner };
    if (clearOwner) hydratedFor = null;
    forgetKeptPhotos();
    emit();
  },
  /** Take a photo out of the picker (e.g. not a diving photo). Only photos not yet in a run. */
  removePhoto(id: string) {
    if (state.work[id]) return;
    const photo = state.photos.find((p) => p.id === id);
    if (photo) forgetPhoto(photo.uri);
    discoverStore.set({ photos: state.photos.filter((p) => p.id !== id), selected: state.selected.filter((x) => x !== id) });
  },
  /**
   * Leaving the picker without running 바닷속 친구 찾기: drop the photos that were never analysed.
   * With no run at all the whole session goes; a started run keeps only its own photos.
   */
  discardUnstarted() {
    const started = new Set(Object.keys(state.work));
    if (started.size === 0) {
      if (state.photos.length) discoverStore.reset();
      return;
    }
    const drop = state.photos.filter((p) => !started.has(p.id));
    if (!drop.length) return;
    drop.forEach((p) => forgetPhoto(p.uri));
    discoverStore.set({ photos: state.photos.filter((p) => started.has(p.id)), selected: state.selected.filter((x) => started.has(x)) });
  },
  toggle(id: string) {
    const i = state.selected.indexOf(id);
    const selected = i >= 0 ? state.selected.filter((x) => x !== id) : [...state.selected, id];
    discoverStore.set({ selected });
  },
  patchWork(id: string, patch: Partial<PhotoWork>) {
    const prev = state.work[id];
    if (!prev) return;
    discoverStore.set({ work: { ...state.work, [id]: { ...prev, ...patch } } });
  },
  chooseLog(date: string, logId: string | null) {
    discoverStore.set({ logChoice: { ...state.logChoice, [date]: logId } });
  },
  currentPhoto(): PickedPhoto | undefined {
    const id = state.selected[state.current];
    return state.photos.find((p) => p.id === id);
  },
  /** Index of the next photo still waiting after `from` (or the first one if none after). */
  nextOpen(from = state.current): number {
    const order = state.selected.map((_, i) => i);
    const after = order.filter((i) => i > from).concat(order.filter((i) => i <= from));
    return after.find((i) => i !== from && isOpen(state.work[state.selected[i]])) ?? -1;
  },
  /** Photos of a started run that are neither saved nor skipped. */
  openCount(): number {
    if (!Object.keys(state.work).length) return 0;
    return state.selected.filter((id) => isOpen(state.work[id])).length;
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useDiscover() {
  return useSyncExternalStore(discoverStore.subscribe, discoverStore.get, discoverStore.get);
}

/** "HH:MM" → minutes after midnight. */
const hm = (v: unknown) => {
  const m = typeof v === "string" ? /^(\d{1,2}):(\d{2})$/.exec(v.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export type LogMatch = {
  log: DiveLog | undefined;
  /** Logs dated the same day as the photo. */
  sameDay: DiveLog[];
  /** True when several logs fit and we picked one by guess (the diver should check). */
  guessed: boolean;
};

/**
 * Which dive log a photo belongs to. The diver's choice for that date wins; otherwise a single
 * same-day log is used, and with several the dive whose entry→exit window contains (or is closest
 * before) the shooting time.
 */
export function matchLog(photo: PickedPhoto | undefined, logs: DiveLog[] | undefined, choice: LogChoice): LogMatch {
  if (!photo?.takenAt || !logs) return { log: undefined, sameDay: [], guessed: false };
  const day = localDate(photo.takenAt);
  const sameDay = logs.filter((l) => l.date === day);
  if (day in choice) {
    const id = choice[day];
    return { log: id ? logs.find((l) => l.id === id) : undefined, sameDay, guessed: false };
  }
  if (sameDay.length <= 1) return { log: sameDay[0], sameDay, guessed: false };

  const t = new Date(photo.takenAt);
  const at = t.getHours() * 60 + t.getMinutes();
  let best: DiveLog | undefined;
  let bestScore = Infinity;
  for (const l of sameDay) {
    const start = hm(l.details.timeIn);
    if (start == null) continue;
    const end = hm(l.details.timeOut) ?? start + (Number(l.details.bottom) || 60);
    // Inside the dive window scores 0; otherwise distance in minutes (after the dive counts double).
    const score = at < start ? start - at : at <= end + 10 ? 0 : (at - end) * 2;
    if (score < bestScore) {
      bestScore = score;
      best = l;
    }
  }
  return { log: best ?? sameDay[0], sameDay, guessed: !best || bestScore > 0 };
}

/**
 * Species the diver confirmed from photos in this app session, newest last. The new-log form
 * shows the ones confirmed while it was open (between "만난 생물" and "사진으로 생물 추가"), so
 * returning from the photo flow visibly lists 환도상어 instead of looking like nothing happened,
 * and links those observations to the log once it is saved. Memory only: the form lives briefly.
 */
export type RecentSave = { observationId: string; species: ApiSpecies | null; photoUri: string; at: number };
let recent: RecentSave[] = [];
const recentListeners = new Set<() => void>();

export const recentSaves = {
  add(item: RecentSave) {
    recent = [...recent.filter((r) => r.observationId !== item.observationId), item].slice(-50);
    recentListeners.forEach((l) => l());
  },
  get: () => recent,
  subscribe(l: () => void) {
    recentListeners.add(l);
    return () => recentListeners.delete(l);
  },
};

/** Photo-confirmed species saved at or after `since` (ms). */
export function useRecentSaves(since: number): RecentSave[] {
  const all = useSyncExternalStore(recentSaves.subscribe, recentSaves.get, recentSaves.get);
  return all.filter((r) => r.at >= since);
}
