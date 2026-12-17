import { AppState } from "react-native";
import { ApiError, api, currentToken } from "../api/client";

/**
 * Tiny product-analytics queue (server: POST /v1/events, admin: /admin "나의 바다" card).
 *
 * - Events wait in memory and go out in one batch every 10 s, or when the app goes to the background.
 * - A failed send is retried with the next batch; with no network the queue is capped at 200 (oldest dropped).
 * - Signed-out events are dropped: the server only accepts signed-in users.
 * - Only names on the server allow-list are accepted; props stay small (ids and counts, never free text).
 */
export type EventName =
  | "sea_view"
  | "sea_leave"
  | "sea_creature_tap"
  | "sea_visitor_site_click"
  | "sea_sound_set"
  | "starter_picked"
  | "sea_new_residents_shown"
  // 사진으로 친구 찾기: one per photo when the diver decides (admin AI 식별 로그 timing).
  | "discover_result";

export type EventProps = Record<string, string | number | boolean | null>;

type Queued = { name: EventName; props: EventProps; at: string };

const FLUSH_MS = 10_000;
const MAX_QUEUE = 200;
const MAX_BATCH = 50;

let queue: Queued[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

export function track(name: EventName, props: EventProps = {}) {
  if (!currentToken()) return;
  queue.push({ name, props, at: new Date().toISOString() });
  if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
  if (!timer) timer = setTimeout(() => void flush(), FLUSH_MS);
}

export async function flush(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (sending || queue.length === 0) return;
  if (!currentToken()) {
    queue = [];
    return;
  }
  sending = true;
  try {
    while (queue.length) {
      const batch = queue.slice(0, MAX_BATCH);
      try {
        await api("/v1/events", { method: "POST", body: { events: batch } });
        queue = queue.slice(batch.length);
      } catch (error) {
        // 4xx (bad batch, signed out) will never succeed: drop it. Network/5xx: keep for the next round.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 429) {
          queue = queue.slice(batch.length);
          continue;
        }
        if (!timer) timer = setTimeout(() => void flush(), FLUSH_MS * 3);
        break;
      }
    }
  } finally {
    sending = false;
  }
}

AppState.addEventListener("change", (state) => {
  if (state === "background" || state === "inactive") void flush();
});
