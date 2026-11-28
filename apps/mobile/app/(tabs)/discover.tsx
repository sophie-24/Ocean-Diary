import { useCallback } from "react";
import { useFocusEffect } from "expo-router";
import { DiscoverSelectScreen } from "../../src/features/discover/DiscoverSelectScreen";
import { discoverStore } from "../../src/features/discover/discoverStore";

export default function DiscoverTab() {
  useFocusEffect(
    useCallback(() => {
      const s = discoverStore.get();
      // If every selected photo is done (saved or skipped), clear the session
      // so the user sees a fresh start when returning to the tab.
      if (s.selected.length > 0 && s.selected.every((id) => s.work[id]?.saved || s.work[id]?.skipped)) {
        discoverStore.reset();
      }
    }, []),
  );

  return <DiscoverSelectScreen />;
}
