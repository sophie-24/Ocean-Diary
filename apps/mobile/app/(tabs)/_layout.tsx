import { Tabs } from "expo-router";
import { TabBar } from "../../src/components/TabBar";

export default function TabsLayout() {
  // backBehavior "history": 닫기/뒤로가 직전에 있던 탭으로 돌아가요 (기본값은 항상 홈).
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} backBehavior="history" screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: "홈" }} />
      <Tabs.Screen name="log" options={{ title: "로그북" }} />
      <Tabs.Screen name="discover" options={{ title: "발견" }} />
      <Tabs.Screen name="dogam" options={{ title: "탐험" }} />
      {/* 나의 바다: 탭에서 제외 — 사이트 상세·도감에서 진입 */}
      <Tabs.Screen name="sea" options={{ title: "나의 바다", href: null }} />
    </Tabs>
  );
}
