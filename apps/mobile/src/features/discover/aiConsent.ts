import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ClientConfig } from "../../api/discover";

/**
 * Consent to send a photo to the external AI provider (App Store 5.1.2(i): explicit permission
 * before personal data goes to a third-party AI). Asked once during onboarding, as part of the
 * 발견 intro; anyone who chose "나중에" is asked again the first time they analyse a photo.
 * Keyed by provider + disclosure version, so a changed provider or notice asks again.
 */
const consentKey = (c: Pick<ClientConfig, "external_ai_provider" | "external_ai_consent_version">) =>
  `ocean-diary:ai-consent:${c.external_ai_provider}:${c.external_ai_consent_version}`;

export function aiNeedsConsent(c: ClientConfig | undefined): boolean {
  return !!c?.external_ai_processing;
}

export async function hasAiConsent(c: ClientConfig): Promise<boolean> {
  if (!c.external_ai_processing) return true;
  return !!(await AsyncStorage.getItem(consentKey(c)).catch(() => null));
}

export async function grantAiConsent(c: ClientConfig): Promise<void> {
  await AsyncStorage.setItem(consentKey(c), new Date().toISOString()).catch(() => undefined);
}

/** "OpenAI, 미국" style label for the disclosure copy. */
export function providerLabel(c: ClientConfig | undefined): string {
  const p = c?.external_ai_provider;
  return p === "openai" ? "OpenAI, 미국" : (p ?? "외부 AI");
}
