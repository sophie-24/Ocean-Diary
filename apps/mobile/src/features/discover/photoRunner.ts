import type { QueryClient } from "@tanstack/react-query";
import { getClientConfig, identify, organismsOf, uploadPhoto } from "../../api/discover";
import { discoverStore } from "./discoverStore";

/**
 * Upload + identify for the photos of a 발견 run, shared by the analysing screen and a background
 * queue. When a run starts, every selected photo is queued (three at a time), so while the diver
 * confirms photo 1 the next ones are already analysed and open instantly. One promise per photo:
 * the screen and the queue never upload or identify the same photo twice.
 */
const inflight = new Map<string, Promise<void>>();
// The server identifies several photos at once (worker concurrency 4), so keep 3 in flight.
const CONCURRENCY = 3;

export function runPhoto(id: string, qc: QueryClient): Promise<void> {
  const existing = inflight.get(id);
  if (existing) return existing;
  const run = (async () => {
    const w = discoverStore.get().work[id];
    const photo = discoverStore.get().photos.find((p) => p.id === id);
    if (!w || !photo) throw new Error("PHOTO_GONE");
    if (w.candidates) return;
    // Results belong to this run only: a reset or a new session gives the photo new keys.
    const same = () => discoverStore.get().work[id]?.identifyKey === w.identifyKey;
    const stop = () => !same() || !!discoverStore.get().work[id]?.skipped;
    let mediaId = w.mediaId;
    if (!mediaId) {
      const config = await qc.fetchQuery({ queryKey: ["client-config"], queryFn: getClientConfig, staleTime: 5 * 60_000 });
      mediaId = await uploadPhoto(photo, config, w.intentKey);
      if (!same()) return;
      discoverStore.patchWork(id, { mediaId });
    }
    if (stop()) return;
    const job = await identify(mediaId, w.identifyKey, stop);
    if (same()) discoverStore.patchWork(id, { jobId: job.job_id, candidates: job.candidates, organisms: organismsOf(job) });
  })().finally(() => inflight.delete(id));
  inflight.set(id, run);
  return run;
}

/** Start analysing every open photo of the run in the background, in selection order. */
export function prefetchRun(qc: QueryClient) {
  const { selected, work } = discoverStore.get();
  const queue = selected.filter((id) => work[id] && !work[id].saved && !work[id].skipped && !work[id].candidates);
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      // Errors surface when the diver reaches that photo (the screen retries it).
      await runPhoto(id, qc).catch(() => undefined);
    }
  };
  for (let i = 0; i < CONCURRENCY; i++) void worker();
}
