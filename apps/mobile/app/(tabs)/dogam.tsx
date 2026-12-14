import { useState } from "react";
import { DogamScreen } from "../../src/features/dogam/DogamScreen";
import { SiteMapScreen } from "../../src/features/dogam/SiteMapScreen";
import type { MapBookTab } from "../../src/features/dogam/MapBookTabs";

/**
 * 도감 탭 — 생물 도감 뷰(default)와 실측 다이빙 명소 지도 뷰를 상단 서브탭으로 전환.
 * 지도는 실제 OSM/위성 타일 위에 명소 핀을 찍어요 (SiteMapScreen).
 */
export default function DogamTab() {
  const [view, setView] = useState<MapBookTab>("book");
  const onChange = (next: MapBookTab) => setView(next);
  return view === "map"
    ? <SiteMapScreen mapBookTab={{ active: "map", onChange }} />
    : <DogamScreen mapBookTab={{ active: "book", onChange }} />;
}
