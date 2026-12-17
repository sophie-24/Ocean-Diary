import { useSyncExternalStore } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Txt } from "../../components/ui/Txt";
import { colors } from "../../theme/tokens";

/**
 * 회원가입 없이 둘러보기: when a guest reaches for an account feature (writing a log, 발견,
 * settings…), this sheet asks them to log in / sign up instead of failing.
 * Open it with `requireAccount(reason)`; AuthGate also opens it for account-only routes.
 */

export type AccountReason = "log" | "discover" | "diary" | "report" | "profile" | "other";

const COPY: Record<AccountReason, { title: string; body: string }> = {
  log: { title: "다이빙 기록은 로그인 후에 남길 수 있어요", body: "로그북은 계정에 저장돼서\n폰을 바꿔도 그대로 남아요." },
  discover: { title: "사진으로 친구 찾기는 로그인 후에 쓸 수 있어요", body: "찾은 생물은 내 도감과 바다에\n바로 모여요." },
  diary: { title: "그림일기는 로그인 후에 쓸 수 있어요", body: "다이빙 기록과 함께\n계정에 저장돼요." },
  report: { title: "제보는 로그인 후에 보낼 수 있어요", body: "보낸 제보는 계정으로\n확인하고 답을 드려요." },
  profile: { title: "설정은 로그인 후에 볼 수 있어요", body: "닉네임, 계정 관리는\n로그인한 뒤에 바꿀 수 있어요." },
  other: { title: "로그인이 필요한 기능이에요", body: "로그인하면 기록이 계정에 저장돼요." },
};

type State = { reason: AccountReason | null };
let state: State = { reason: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Shows the login / sign-up sheet. */
export function requireAccount(reason: AccountReason = "other") {
  if (state.reason) return;
  set({ reason });
}

export function LoginPromptSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { reason } = useSyncExternalStore(subscribe, () => state, () => state);
  const close = () => set({ reason: null });
  const copy = COPY[reason ?? "other"];

  return (
    <Modal visible={!!reason} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable accessibilityRole="button" accessibilityLabel="닫기" style={styles.scrim} onPress={close} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.grabber} />
        <Txt accessibilityRole="header" size={19} weight="black" align="center">
          {copy.title}
        </Txt>
        <Txt size={14} color={colors.ink2} align="center" style={{ marginTop: 8 }}>
          {copy.body}
        </Txt>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            close();
            router.push("/login");
          }}
          style={styles.primary}
        >
          <Txt size={16} weight="extraBold" color={colors.white}>
            로그인 / 회원가입
          </Txt>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={close} style={styles.secondary}>
          <Txt size={14} weight="bold" color={colors.ink2}>
            계속 둘러보기
          </Txt>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 24,
    paddingTop: 10,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line, marginBottom: 20 },
  primary: { marginTop: 24, height: 54, borderRadius: 12, backgroundColor: colors.oceanBlue, alignItems: "center", justifyContent: "center" },
  secondary: { height: 48, alignItems: "center", justifyContent: "center", marginTop: 4 },
});
