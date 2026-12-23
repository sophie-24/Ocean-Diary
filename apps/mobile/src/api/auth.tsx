import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQueryClient } from "@tanstack/react-query";
import { supabase, supabaseEnabled } from "../lib/supabase";
import { DEV_AUTH_TOKEN, configureApiAuth } from "./client";
import { discoverStore } from "../features/discover/discoverStore";
import {
  signInWithApple as signInWithAppleNative,
  signInWithProvider,
  type OAuthProvider,
  type OAuthResult,
} from "../features/auth/oauth";

type AuthState = {
  /** True while the stored session is being restored at launch. */
  loading: boolean;
  /** Signed in (Supabase session) or using the local development token. */
  signedIn: boolean;
  email: string | null;
  /** Display name chosen in the app ("~님의 바다"). Null until the diver picks one. */
  nickname: string | null;
  /** Best-effort prefill from the login provider (Apple/Kakao/Google name), never saved by itself. */
  suggestedNickname: string;
  /** Login provider of this session: "apple" | "kakao" | "google" | "email" | null. */
  provider: string | null;
  /** Signed in AND past the nickname step (always true for the local dev token). */
  profileReady: boolean;
  /** Stable id of the signed-in account ("dev" for the local development token). */
  userId: string | null;
  usingDevToken: boolean;
  /** 회원가입 없이 둘러보기: browsing without an account (never true while signed in). */
  guest: boolean;
  /** Enter guest browsing from the login screen. Cleared again by any sign-in or sign-out. */
  startGuest: () => void;
  /** True when this account has a Sign in with Apple identity (tokens must be revoked on delete). */
  hasAppleIdentity: boolean;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  /** Email + password sign-in for pre-created accounts (App Review demo account). Never creates accounts. */
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWith: (provider: OAuthProvider) => Promise<OAuthResult>;
  signInWithApple: () => Promise<OAuthResult>;
  setNickname: (nickname: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

/** Device flag so a guest who closes the app comes back to browsing, not the login screen. */
const GUEST_KEY = "mola:guest.v1";

/** user_metadata key. Not "nickname": providers such as Kakao may already write that one. */
const NICKNAME_KEY = "mola_nickname";

function savedNickname(session: Session | null): string | null {
  const value = session?.user.user_metadata?.[NICKNAME_KEY];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function suggestedNickname(session: Session | null): string {
  const meta = session?.user.user_metadata ?? {};
  const raw = [meta.full_name, meta.name, meta.user_name].find((v) => typeof v === "string" && v.trim());
  return typeof raw === "string" ? raw.trim().slice(0, 12) : "";
}

/**
 * 이메일 로그인 실패 이유를 구분해서 보여 준다. 예전엔 무엇이든 "이메일 또는 비밀번호를 확인해 주세요"라서
 * 인증 안 된 계정·네트워크 문제·요청 제한을 비밀번호 오류로 착각하기 쉬웠다.
 */
function passwordErrorMessage(error: { code?: string; status?: number; message?: string; name?: string }): string {
  const code = error.code ?? "";
  if (code === "email_not_confirmed") return "이메일 인증이 끝나지 않은 계정이에요. 관리자에게 계정 확인을 요청해 주세요.";
  if (code === "invalid_credentials") return "이메일 또는 비밀번호가 맞지 않아요.";
  if (code === "user_banned") return "사용이 중지된 계정이에요.";
  if (code === "over_request_rate_limit" || error.status === 429) return "로그인 시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.";
  if (error.name === "AuthRetryableFetchError" || !error.status) return "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.";
  return `로그인하지 못했어요 (${code || error.status}).`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(supabaseEnabled);
  const usingDevToken = !supabaseEnabled && !!DEV_AUTH_TOKEN;
  const queryClient = useQueryClient();
  const [guestFlag, setGuestFlag] = useState(false);
  const [guestLoaded, setGuestLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(GUEST_KEY)
      .then((v) => active && setGuestFlag(v === "1"))
      .catch(() => undefined)
      .finally(() => active && setGuestLoaded(true));
    return () => {
      active = false;
    };
  }, []);

  const setGuest = (on: boolean) => {
    setGuestFlag(on);
    void (on ? AsyncStorage.setItem(GUEST_KEY, "1") : AsyncStorage.removeItem(GUEST_KEY)).catch(() => undefined);
  };

  // A real account replaces guest browsing for good.
  useEffect(() => {
    if (session && guestFlag) setGuest(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, guestFlag]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Configure synchronously so the very first queries already carry the token.
  configureApiAuth(
    () => session?.access_token ?? (usingDevToken ? DEV_AUTH_TOKEN : null),
    () => {
      if (supabase) void supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
      discoverStore.reset(true);
      setSession(null);
    },
  );

  const value = useMemo<AuthState>(
    () => ({
      loading: loading || !guestLoaded,
      signedIn: !!session || usingDevToken,
      email: session?.user.email ?? null,
      nickname: savedNickname(session),
      suggestedNickname: suggestedNickname(session),
      provider: (session?.user.app_metadata?.provider as string | undefined) ?? null,
      profileReady: usingDevToken || (!!session && !!savedNickname(session)),
      userId: session?.user.id ?? (usingDevToken ? "dev" : null),
      usingDevToken,
      guest: guestFlag && !session && !usingDevToken,
      startGuest: () => setGuest(true),
      hasAppleIdentity:
        !!session?.user.identities?.some((identity) => identity.provider === "apple")
        || !!(session?.user.app_metadata?.providers as string[] | undefined)?.includes("apple"),
      async sendCode(email) {
        if (!supabase) throw new Error("로그인 설정이 아직 없어요.");
        const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
        if (error) throw error;
      },
      async verifyCode(email, code) {
        if (!supabase) throw new Error("로그인 설정이 아직 없어요.");
        const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
        if (error) throw error;
        setSession(data.session);
      },
      async signInWithPassword(email, password) {
        if (!supabase) throw new Error("로그인 설정이 아직 없어요.");
        const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (error) throw new Error(passwordErrorMessage(error));
        setSession(data.session);
      },
      async signInWith(provider) {
        const result = await signInWithProvider(provider);
        if (result.kind === "success") setSession(result.session);
        return result;
      },
      async signInWithApple() {
        const result = await signInWithAppleNative();
        if (result.kind === "success") setSession(result.session);
        return result;
      },
      async setNickname(next) {
        if (!supabase) throw new Error("로그인 설정이 아직 없어요.");
        const { error } = await supabase.auth.updateUser({ data: { [NICKNAME_KEY]: next } });
        if (error) throw error;
        const { data } = await supabase.auth.getSession();
        setSession(data.session);
      },
      async signOut() {
        if (supabase) await supabase.auth.signOut();
        discoverStore.reset(true);
        setGuest(false);
        setSession(null);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, guestLoaded, guestFlag, session, usingDevToken],
  );

  // Bring back an interrupted 발견 session for this account.
  useEffect(() => {
    if (value.userId) void discoverStore.hydrate(value.userId);
  }, [value.userId]);

  // Account data read as empty while browsing as a guest (see accountGet in queries.ts):
  // refetch everything whenever the account changes, e.g. right after a guest signs up.
  const prevUser = useRef(value.userId);
  useEffect(() => {
    if (prevUser.current === value.userId) return;
    prevUser.current = value.userId;
    void queryClient.invalidateQueries();
  }, [value.userId, queryClient]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
