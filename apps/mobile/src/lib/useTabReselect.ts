import { useEffect, useRef } from "react";
import { useNavigation } from "expo-router";

/**
 * Runs `onReselect` when the diver taps the tab bar item of the tab that is already showing
 * (TabBar emits "tabPress" for every tap). For lists, prefer `useScrollToTop(ref)`; this hook is for
 * screens whose "back to the top" means more than scrolling (e.g. home collapses its sheet).
 */
export function useTabReselect(onReselect: () => void) {
  const navigation = useNavigation();
  const cb = useRef(onReselect);
  cb.current = onReselect;
  useEffect(() => {
    const unsubs: (() => void)[] = [];
    // Walk up to the tab navigator: the listener on a nested screen still hears its tab's press.
    let nav: any = navigation;
    while (nav) {
      unsubs.push(
        nav.addListener("tabPress", (e: { defaultPrevented?: boolean }) => {
          if (navigation.isFocused() && !e.defaultPrevented) requestAnimationFrame(() => cb.current());
        }),
      );
      nav = nav.getParent?.();
    }
    return () => unsubs.forEach((u) => u());
  }, [navigation]);
}
