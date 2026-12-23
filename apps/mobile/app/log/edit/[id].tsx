import { useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { StateView } from "../../../src/components/ui/StateView";
import { useDiveLog } from "../../../src/api/queries";
import { LogFormScreen } from "../../../src/features/log/LogFormScreen";
import { colors } from "../../../src/theme/tokens";

/** 기록 수정: the new-log form, filled with the saved log. */
export default function LogEditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: log, isLoading, error, refetch } = useDiveLog(String(id ?? ""));
  if (!log) {
    return (
      <SafeAreaView style={{ flex: 1, justifyContent: "center", backgroundColor: colors.mist }}>
        <StateView loading={isLoading} error={error} onRetry={() => void refetch()} empty="기록을 찾을 수 없어요" />
      </SafeAreaView>
    );
  }
  return <LogFormScreen key={log.id} editLog={log} />;
}
