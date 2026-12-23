import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as AppleAuthentication from "expo-apple-authentication";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Txt } from "../src/components/ui/Txt";
import { useAuth } from "../src/api/auth";
import { GoogleLogo, KakaoLogo } from "../src/features/auth/ProviderLogos";
import { colors } from "../src/theme/tokens";
import { KeyboardAwareScrollView } from "../src/components/ui/KeyboardAware";
import {
  coolDownOAuthBrowser,
  isAppleSignInAvailable,
  warmUpOAuthBrowser,
} from "../src/features/auth/oauth";

const MOLA_LOGO = require("../assets/icon.png");

/**
 * 이메일 로그인 칸 상태를 화면 밖에 잠깐 보관한다. 키보드·자동완성(비밀번호 채우기) 중에 화면이
 * 다시 그려지거나 다시 열려도 열어 둔 이메일 칸과 입력한 이메일이 사라지지 않게. 비밀번호는 보관하지 않는다.
 */
const emailDraft = { open: false, email: "" };

export default function LoginScreen() {
  const router = useRouter();
  const { signInWith, signInWithApple, signInWithPassword, startGuest } = useAuth();
  const [emailOpen, setEmailOpenState] = useState(emailDraft.open);
  const [email, setEmailState] = useState(emailDraft.email);
  const setEmailOpen = (open: boolean) => {
    emailDraft.open = open;
    setEmailOpenState(open);
  };
  const setEmail = (v: string) => {
    emailDraft.email = v;
    setEmailState(v);
  };
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [password, setPassword] = useState("");
  const [oauthBusy, setOauthBusy] = useState<null | "google" | "kakao" | "apple" | "email">(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 회원가입 없이 둘러보기: browse 홈·도감·탐험; account features ask to log in later.
  const browse = () => {
    if (oauthBusy) return;
    startGuest();
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  // Pre-warm the auth tab so the first social login opens instantly.
  useEffect(() => {
    warmUpOAuthBrowser();
    return () => coolDownOAuthBrowser();
  }, []);

  useEffect(() => {
    let active = true;
    void isAppleSignInAvailable().then((ok) => {
      if (active) setAppleAvailable(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  const signInApple = async () => {
    if (oauthBusy) return;
    setOauthBusy("apple");
    setError(null);
    try {
      const result = await signInWithApple();
      if (result.kind === "error") setError(result.message);
    } catch (e) {
      setError((e as Error)?.message ?? "로그인 중 오류가 났어요.");
    } finally {
      setOauthBusy(null);
    }
  };

  const signInEmail = async () => {
    if (oauthBusy) return;
    if (!email.trim() || !password) {
      setError("이메일과 비밀번호를 모두 입력해 주세요.");
      return;
    }
    setOauthBusy("email");
    setError(null);
    try {
      await signInWithPassword(email, password);
    } catch (e) {
      setError((e as Error)?.message ?? "로그인 중 오류가 났어요.");
    } finally {
      setOauthBusy(null);
    }
  };

  const signInSocial = async (provider: "google" | "kakao") => {
    if (oauthBusy) return;
    setOauthBusy(provider);
    setError(null);
    try {
      const result = await signInWith(provider);
      if (result.kind === "error") setError(result.message);
      // success flips the auth state and the AuthGate navigates away automatically
    } catch (e) {
      setError((e as Error)?.message ?? "로그인 중 오류가 났어요.");
    } finally {
      setOauthBusy(null);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <KeyboardAwareScrollView contentContainerStyle={styles.body} keyboardGap={72} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <Image
            source={MOLA_LOGO}
            style={styles.logo}
            contentFit="contain"
            accessibilityIgnoresInvertColors
          />
          <Txt accessibilityRole="header" size={28} weight="black" align="center" style={{ marginTop: 20 }}>
            바다에서 만난 친구들을{"\n"}도감과 그림일기로
          </Txt>
        </View>

        <View style={styles.buttons}>
          {/* Social buttons sit in a narrower column, about as wide as the headline's
              first line, so they don't stretch edge to edge. */}
          <View style={styles.socialColumn}>
          {/* Apple requires its own button component; keep it at least as prominent as the others. */}
          {appleAvailable ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={12}
              onPress={signInApple}
              style={[styles.appleButton, oauthBusy && { opacity: 0.6 }]}
            />
          ) : null}

          {/* Kakao: scopes are limited to profile_nickname + profile_image in oauth.ts
              (no account_email), so this doesn't need biz-app review to work. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="카카오로 계속하기"
            disabled={!!oauthBusy}
            onPress={() => signInSocial("kakao")}
            style={[styles.social, styles.kakao, oauthBusy && { opacity: 0.6 }]}
          >
            <View style={styles.logoSlot}>
              <KakaoLogo size={22} />
            </View>
            <Txt size={16} weight="extraBold" color="#191600">
              {oauthBusy === "kakao" ? "카카오로 이동 중…" : "카카오로 계속하기"}
            </Txt>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Google로 계속하기"
            disabled={!!oauthBusy}
            onPress={() => signInSocial("google")}
            style={[styles.social, styles.google, oauthBusy && { opacity: 0.6 }]}
          >
            <View style={styles.logoSlot}>
              <GoogleLogo size={20} />
            </View>
            <Txt size={16} weight="extraBold" color={colors.navy}>
              {oauthBusy === "google" ? "Google로 이동 중…" : "Google로 계속하기"}
            </Txt>
          </Pressable>
          </View>

          {/* 한 번 열면 닫지 않는다: 예전엔 같은 글자를 다시 누르면 칸이 닫혀서, 키보드를 내리려고
              위쪽을 누르다 입력하던 칸이 사라졌다. */}
          {emailOpen ? null : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setEmailOpen(true)}
              style={{ alignItems: "center", paddingVertical: 8 }}
            >
              <Txt size={13} weight="bold" color={colors.ink2}>
                이메일로 로그인 (기존 계정)
              </Txt>
            </Pressable>
          )}
          {emailOpen ? (
            <View style={[styles.socialColumn, { gap: 8 }]}>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="이메일"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
                autoComplete="email"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
                accessibilityLabel="이메일"
                style={styles.input}
              />
              <TextInput
                ref={passwordRef}
                value={password}
                onChangeText={setPassword}
                placeholder="비밀번호"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={() => void signInEmail()}
                accessibilityLabel="비밀번호"
                style={styles.input}
              />
              <Pressable
                accessibilityRole="button"
                disabled={!!oauthBusy}
                onPress={() => void signInEmail()}
                style={[styles.social, { backgroundColor: colors.navy }, oauthBusy && { opacity: 0.6 }]}
              >
                <Txt size={16} weight="extraBold" color={colors.white}>
                  {oauthBusy === "email" ? "로그인 중…" : "이메일로 로그인"}
                </Txt>
              </Pressable>
            </View>
          ) : null}

          {error ? (
            <Txt size={13} weight="bold" color={colors.coral} align="center" accessibilityLiveRegion="assertive" style={{ marginTop: 8 }}>
              {error}
            </Txt>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={browse}
            hitSlop={6}
            style={{ alignItems: "center", paddingVertical: 10, marginTop: 4 }}
          >
            <Txt size={14} weight="bold" color={colors.ink2} style={{ textDecorationLine: "underline" }}>
              회원가입 없이 둘러보기
            </Txt>
          </Pressable>

          {/* Legal + sign-up notice. Supabase OAuth auto-creates the account on first
              login, so we tell the diver up-front and link the privacy policy they're
              agreeing to by continuing. */}
          <Txt size={11} color={colors.ink2} align="center" style={styles.legal}>
            처음이면 자동으로 가입돼요. 계속하면{" "}
            <Txt
              size={11}
              weight="bold"
              color={colors.oceanBlue}
              onPress={() => router.push("/legal/privacy")}
            >
              개인정보 처리방침
            </Txt>
            에 동의하는 것으로 간주돼요.{"\n"}
            회원탈퇴는 로그인 후 '설정'에서 언제든 할 수 있어요.
          </Txt>
        </View>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.mist },
  body: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 24, paddingVertical: 24, gap: 48 },
  hero: { alignItems: "center" },
  logo: { width: 120, height: 120, borderRadius: 12 },
  buttons: { gap: 12 },
  // ~ width of "바다에서 만난 친구들을" at 28pt black. Apple HIG minimum is 140x30pt.
  socialColumn: { width: "100%", maxWidth: 280, alignSelf: "center", gap: 12 },
  logoSlot: { position: "absolute", left: 18, height: 50, justifyContent: "center" },
  appleButton: { height: 50, width: "100%" },
  social: { height: 50, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  kakao: { backgroundColor: "#FEE500" },
  google: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.line },
  input: { height: 48, borderRadius: 12, borderWidth: 1.5, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 14, fontSize: 15 },
  legal: { marginTop: 20, paddingHorizontal: 8, lineHeight: 18 },
});
