import { useLocalSearchParams } from "expo-router";
import { SiteDetailScreen } from "../../src/features/dogam/SiteDetailScreen";

export default function SiteDetailRoute() {
  const { no } = useLocalSearchParams<{ no: string }>();
  return <SiteDetailScreen no={String(no ?? "")} />;
}
