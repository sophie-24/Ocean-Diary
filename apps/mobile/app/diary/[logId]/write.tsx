import { useLocalSearchParams } from "expo-router";
import { DiaryWriteScreen } from "../../../src/features/diary/DiaryWriteScreen";

export default function DiaryWriteRoute() {
  const { logId, mode } = useLocalSearchParams<{ logId: string; mode?: string }>();
  return <DiaryWriteScreen logId={String(logId ?? "")} editOnly={mode === "edit"} />;
}
