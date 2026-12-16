import { useEffect, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { DogamScreen } from "../../src/features/dogam/DogamScreen";
import { SiteMapScreen } from "../../src/features/dogam/SiteMapScreen";
import type { MapBookTab } from "../../src/features/dogam/MapBookTabs";

/**
 * 도감 탭 — 실측 다이빙 명소 지도 뷰(default)와 생물 도감 뷰를 상단 서브탭으로 전환.
 * 지도는 실제 OSM/위성 타일 위에 명소 핀을 찍어요 (SiteMapScreen).
 *
 * Deep link from other screens (e.g. 발견 "도감에서 보기"):
 *   router.navigate({ pathname: "/dogam", params: { view: "book", species: "006" } })
 * switches to the 도감 view and opens that species' detail on top, so 뒤로 lands on the 도감 list.
 */
export default function DogamTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string; species?: string }>();
  const [view, setView] = useState<MapBookTab>(params.view === "book" ? "book" : "map");
  const onChange = (next: MapBookTab) => setView(next);

  useEffect(() => {
    if (!params.view && !params.species) return;
    if (params.view === "book" || params.view === "map") setView(params.view);
    const no = params.species;
    // Clear the params so coming back to the tab (or the same species again) behaves normally.
    router.setParams({ view: undefined, species: undefined });
    if (no) router.push({ pathname: "/species/[no]", params: { no } });
  }, [params.view, params.species, router]);

  return view === "map"
    ? <SiteMapScreen mapBookTab={{ active: "map", onChange }} />
    : <DogamScreen mapBookTab={{ active: "book", onChange }} />;
}
