import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import type { BottomTabBarProps } from "expo-router/tabs";
import * as Haptics from "expo-haptics";
import { Txt } from "./ui/Txt";
import { colors, shadow } from "../theme/tokens";

// 4-tab bar — 홈 · 로그북 · 발견 · 도감.
// v3 "조용한 바다": every tab uses the SAME component. The selected tab's icon and
// label turn ocean blue — no pill background, no floating center button.
export type TabKey = "index" | "log" | "discover" | "dogam";

const TABS: Record<TabKey, { label: string; a11y: string }> = {
  index: { label: "홈", a11y: "홈" },
  log: { label: "로그북", a11y: "로그북" },
  discover: { label: "발견", a11y: "발견 · 사진이나 영상 올리기" },
  dogam: { label: "탐험", a11y: "탐험 · 다이빙 명소 지도와 바다 생물 도감" },
};

function TabIcon({ tab, color }: { tab: TabKey; color: string }) {
  const common = {
    fill: "none",
    stroke: color,
    strokeWidth: 1.9,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };
  switch (tab) {
    case "index":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Path d="M4 11 L12 4 L20 11 V20 H14 V14 H10 V20 H4 Z" {...common} />
        </Svg>
      );
    case "log":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Rect x={5} y={3.5} width={14} height={17} rx={2} {...common} />
          <Path d="M9 3.5 V20.5" {...common} />
          <Path d="M12 8.5 H16 M12 12 H16" {...common} />
        </Svg>
      );
    case "discover":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Rect x={3} y={7} width={18} height={13} rx={3} {...common} />
          <Path d="M8 7 L9.5 4.5 H14.5 L16 7" {...common} />
          <Circle cx={12} cy={13.5} r={3.6} {...common} />
        </Svg>
      );
    case "dogam":
      return (
        <Svg width={22} height={22} viewBox="0 0 24 24">
          <Rect x={4} y={4} width={7} height={7} rx={1.5} {...common} />
          <Rect x={13} y={4} width={7} height={7} rx={1.5} {...common} />
          <Rect x={4} y={13} width={7} height={7} rx={1.5} {...common} />
          <Rect x={13} y={13} width={7} height={7} rx={1.5} {...common} />
        </Svg>
      );
  }
}

/** Flat four-tab bar. Selected tab = ocean-blue icon + label; all tabs identical. */
export function TabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const activeName = state.routes[state.index]?.name;
  // 발견 is a full-screen capture task with its own bottom sheet — hide the bar there.
  if (activeName === "discover") return null;

  return (
    <View style={{ backgroundColor: colors.mist }}>
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          shadow.raised,
          {
            backgroundColor: colors.white,
            borderTopColor: colors.line,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        {state.routes.map((route, i) => {
          const tab = route.name as TabKey;
          const meta = TABS[tab];
          if (!meta) return null;
          const focused = i === state.index;
          const fg = focused ? colors.oceanBlue : colors.ink3;
          const onPress = () => {
            // Same event the stock tab bar sends: screens using useScrollToTop jump back to the top
            // when their already-selected tab is tapped again.
            const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) {
              void Haptics.selectionAsync().catch(() => undefined);
              navigateToTab(route.key);
            }
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={meta.a11y}
              style={styles.item}
            >
              <View style={styles.icon}>
                <TabIcon tab={tab} color={fg} />
              </View>
              <Txt size={11} weight={focused ? "bold" : "medium"} color={fg}>
                {meta.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    paddingTop: 8,
    paddingHorizontal: 6,
  },
  item: { flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 3, minHeight: 48 },
  icon: { width: 44, height: 28, alignItems: "center", justifyContent: "center" },
});
