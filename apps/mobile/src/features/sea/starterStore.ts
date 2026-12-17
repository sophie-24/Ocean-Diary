import { useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "../../api/client";

/**
 * 첫 친구 (onboarding starter): one species the diver picks to start their sea with.
 * It lives in the sea as a resident but is NOT counted in 도감. Saved per account on the device and on the
 * server profile (GET/PUT /v1/me/profile) so a reinstall keeps it.
 */

/** Candidates offered in onboarding: 푸른바다거북, 흰동가리, 쥐가오리(리프 만타). */
export const STARTER_CANDIDATES = ["072", "037", "017"] as const;

type State = { userId: string | null; loaded: boolean; no: string | null };
let state: State = { userId: null, loaded: false, no: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const keyFor = (userId: string) => `mola:starter.v1:${userId}`;

type Profile = { starter_species_no: string | null };

async function hydrate(userId: string) {
  if (state.userId === userId && state.loaded) return;
  set({ userId, loaded: false, no: null });
  const local = await AsyncStorage.getItem(keyFor(userId)).catch(() => null);
  if (state.userId !== userId) return;
  // With no device copy, stay "not loaded" until the server answers, so home doesn't ask again
  // for a 첫 친구 that a reinstall only lost locally.
  if (local) set({ loaded: true, no: local });
  try {
    const remote = await api<Profile>("/v1/me/profile");
    if (state.userId !== userId) return;
    set({ loaded: true });
    if (remote.starter_species_no && remote.starter_species_no !== local) {
      set({ no: remote.starter_species_no });
      void AsyncStorage.setItem(keyFor(userId), remote.starter_species_no).catch(() => undefined);
    } else if (!remote.starter_species_no && local) {
      // Picked while offline or before the server knew the field: push it now.
      void api("/v1/me/profile", { method: "PUT", body: { starter_species_no: local } }).catch(() => undefined);
    }
  } catch {
    // Offline or old server: the device copy is enough.
    if (state.userId === userId) set({ loaded: true });
  }
}

export const starterStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  hydrate,
  async pick(no: string) {
    const userId = state.userId;
    set({ no, loaded: true });
    if (!userId) return;
    await AsyncStorage.setItem(keyFor(userId), no).catch(() => undefined);
    await api("/v1/me/profile", { method: "PUT", body: { starter_species_no: no } }).catch(() => undefined);
  },
};

/** The signed-in diver's 첫 친구 (catalog no) or null. */
export function useStarter(userId: string | null) {
  const s = useSyncExternalStore(starterStore.subscribe, starterStore.get, starterStore.get);
  useEffect(() => {
    if (userId) void hydrate(userId);
  }, [userId]);
  return { starterNo: s.userId === userId ? s.no : null, loaded: s.userId === userId && s.loaded };
}
