import { useEffect } from "react";
import { DiscoverSelectScreen } from "../../src/features/discover/DiscoverSelectScreen";
import { discoverStore } from "../../src/features/discover/discoverStore";

/** 사진으로 친구 찾기, opened from a log screen. Finishing the flow pops back to that log. */
export default function DiscoverPickRoute() {
  useEffect(() => {
    const s = discoverStore.get();
    if (s.selected.length > 0 && s.selected.every((id) => s.work[id]?.saved || s.work[id]?.skipped)) discoverStore.reset();
  }, []);
  return <DiscoverSelectScreen standalone />;
}
