import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

/**
 * Consent to share training data with third-party AI providers.
 *
 * App Store guideline 5.1.2(i) requires apps to say clearly when personal data
 * goes to a third-party AI service and to get explicit permission first.
 * Halteres' server sends the athlete's goals, equipment, body metrics, lifts
 * and logged workouts to DeepSeek (default) or Anthropic to write programs,
 * feedback and weekly trends, and workout notes to OpenAI for embeddings, so
 * every such request from the app goes through ensureAIConsent() (or
 * hasAIConsent() for background requests that must never show the prompt).
 *
 * Consent is stored on the device. Bump the key version if the providers or the
 * data sent change in a way users should be asked about again.
 */

export const AI_CONSENT_STORAGE_KEY = "halteres.aiConsent.v1";

export const AI_PROVIDER_NAMES = "DeepSeek, Anthropic and OpenAI";

export const AI_CONSENT_DECLINED_MESSAGE =
  "Halteres needs your OK before it sends your training details to its AI provider. Try again to review it.";

export class AIConsentDeclinedError extends Error {
  constructor() {
    super(AI_CONSENT_DECLINED_MESSAGE);
    this.name = "AIConsentDeclinedError";
  }
}

type ConsentStatus = "unknown" | "granted" | "declined";

type AIConsentState = {
  status: ConsentStatus;
  loaded: boolean;
  promptVisible: boolean;
  load: () => Promise<ConsentStatus>;
  respond: (granted: boolean) => Promise<void>;
  revoke: () => Promise<void>;
};

let pendingResolvers: Array<(granted: boolean) => void> = [];

export const useAIConsentStore = create<AIConsentState>((set, get) => ({
  status: "unknown",
  loaded: false,
  promptVisible: false,

  load: async () => {
    if (get().loaded) return get().status;
    let status: ConsentStatus = "unknown";
    try {
      const stored = await AsyncStorage.getItem(AI_CONSENT_STORAGE_KEY);
      if (stored === "granted") status = "granted";
    } catch {
      // Storage unavailable: treat as not yet asked.
    }
    set({ status, loaded: true });
    return status;
  },

  respond: async (granted: boolean) => {
    set({ status: granted ? "granted" : "declined", promptVisible: false });
    try {
      if (granted) {
        await AsyncStorage.setItem(AI_CONSENT_STORAGE_KEY, "granted");
      } else {
        await AsyncStorage.removeItem(AI_CONSENT_STORAGE_KEY);
      }
    } catch {
      // Keep the in-memory answer even if it can't be saved.
    }
    const resolvers = pendingResolvers;
    pendingResolvers = [];
    for (const resolve of resolvers) resolve(granted);
  },

  revoke: async () => {
    set({ status: "declined" });
    try {
      await AsyncStorage.removeItem(AI_CONSENT_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  },
}));

/** True only if the athlete has already agreed. Never shows the prompt. */
export async function hasAIConsent(): Promise<boolean> {
  const status = await useAIConsentStore.getState().load();
  return status === "granted";
}

/**
 * Resolves when the athlete has agreed to AI processing, showing the consent
 * prompt if they haven't answered yet (or said no before). Throws
 * AIConsentDeclinedError if they decline.
 */
export async function ensureAIConsent(): Promise<void> {
  const store = useAIConsentStore.getState();
  const status = await store.load();
  if (status === "granted") return;

  const granted = await new Promise<boolean>((resolve) => {
    pendingResolvers.push(resolve);
    useAIConsentStore.setState({ promptVisible: true });
  });

  if (!granted) throw new AIConsentDeclinedError();
}
