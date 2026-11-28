/**
 * 제보하기 화면
 * 도감에 없는 생물/명소를 사용자가 학명으로 제보할 수 있다.
 * POST /v1/reports → { type, sci_name, note? }
 */
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ChevronLeft } from "../../components/icons";
import { Txt } from "../../components/ui/Txt";
import { useAuth } from "../../api/auth";
import { colors, fonts } from "../../theme/tokens";

type ReportType = "species" | "site";

export function ReportScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const [type, setType] = useState<ReportType>("species");
  const [sciName, setSciName] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  const canSubmit = sciName.trim().length >= 2 && !sending;

  const submit = async () => {
    if (!canSubmit) return;
    setSending(true);
    try {
      const API = process.env.EXPO_PUBLIC_API_URL ?? "https://mola-api.fly.dev";
      const res = await fetch(`${API}/v1/reports`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          type,
          sci_name: sciName.trim(),
          note: note.trim() || undefined,
        }),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      setDone(true);
    } catch (e: any) {
      Alert.alert("전송 실패", "잠시 후 다시 시도해주세요.");
    } finally {
      setSending(false);
    }
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.navigate("/(tabs)/dogam"));

  if (done) {
    return (
      <SafeAreaView style={[styles.root, styles.center]}>
        <Txt size={40} style={{ marginBottom: 12 }}>
          🎉
        </Txt>
        <Txt size={18} weight="bold" align="center">
          제보해주셔서 감사합니다
        </Txt>
        <Txt size={14} color={colors.ink2} align="center" style={{ marginTop: 8, paddingHorizontal: 32 }}>
          검토 후 도감에 반영할게요.{"\n"}관리자가 확인하면 알림을 보내드릴게요.
        </Txt>
        <Pressable accessibilityRole="button" onPress={goBack} style={styles.cta}>
          <Txt size={15} weight="bold" color={colors.white}>
            도감으로 돌아가기
          </Txt>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        {/* Nav */}
        <View style={styles.nav}>
          <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={goBack} style={styles.backBtn}>
            <ChevronLeft size={20} />
          </Pressable>
          <Txt size={17} weight="bold">
            제보하기
          </Txt>
          <View style={styles.backBtn} />
        </View>

        <View style={styles.body}>
          {/* Type selector */}
          <Txt size={13} weight="bold" color={colors.ink2} style={{ marginBottom: 6 }}>
            유형
          </Txt>
          <View style={styles.segRow}>
            {(["species", "site"] as const).map((t) => (
              <Pressable
                key={t}
                accessibilityRole="button"
                accessibilityState={{ selected: type === t }}
                onPress={() => setType(t)}
                style={[styles.seg, type === t && styles.segOn]}
              >
                <Txt size={14} weight="bold" color={type === t ? colors.white : colors.navy}>
                  {t === "species" ? "바다 생물" : "명소"}
                </Txt>
              </Pressable>
            ))}
          </View>

          {/* Scientific name */}
          <Txt size={13} weight="bold" color={colors.ink2} style={{ marginTop: 20, marginBottom: 6 }}>
            학명 (Scientific name)
          </Txt>
          <TextInput
            value={sciName}
            onChangeText={setSciName}
            placeholder={type === "species" ? "예: Rhincodon typus" : "예: Blue Hole, Belize"}
            placeholderTextColor={colors.ink3}
            autoCapitalize="words"
            autoCorrect={false}
            style={styles.input}
          />

          {/* Optional note */}
          <Txt size={13} weight="bold" color={colors.ink2} style={{ marginTop: 20, marginBottom: 6 }}>
            메모 (선택)
          </Txt>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="어디서 봤는지, 한국 이름 등"
            placeholderTextColor={colors.ink3}
            multiline
            numberOfLines={3}
            style={[styles.input, { height: 80, textAlignVertical: "top" }]}
          />

          <Txt size={12} color={colors.ink3} style={{ marginTop: 12 }}>
            제보해주시면 운영진이 검토 후 도감에 추가합니다.
          </Txt>
        </View>

        {/* Submit */}
        <View style={styles.bottom}>
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={submit}
            style={[styles.cta, !canSubmit && { opacity: 0.45 }]}
          >
            {sending ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Txt size={15} weight="bold" color={colors.white}>
                제출
              </Txt>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  nav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  backBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, paddingHorizontal: 20, paddingTop: 12 },
  segRow: { flexDirection: "row", gap: 8 },
  seg: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  segOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  input: {
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.navy,
  },
  bottom: { paddingHorizontal: 20, paddingBottom: 16 },
  cta: {
    height: 52,
    borderRadius: 10,
    backgroundColor: colors.oceanBlue,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
  },
});
