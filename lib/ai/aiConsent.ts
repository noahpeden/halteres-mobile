import { create } from "zustand";

export const AI_PROVIDER_NAMES = "DeepSeek, Anthropic and OpenAI";
export const AI_CONSENT_DECLINED_MESSAGE =
  "Allow AI data sharing to use this feature. You can still log workouts without it.";

export class AIConsentDeclinedError extends Error {
  constructor() {
    super(AI_CONSENT_DECLINED_MESSAGE);
    this.name = "AIConsentDeclinedError";
  }
}

type AIConsentState = {
  accountId?: string;
  status: "unknown" | "granted" | "declined";
  promptVisible: boolean;
  promptId: number;
  setAccount: (accountId?: string) => void;
  respond: (granted: boolean, promptId: number) => void;
  revoke: () => void;
};

const pendingRequests = new Set<(granted: boolean) => void>();

function resolveRequests(granted: boolean) {
  const requests = Array.from(pendingRequests);
  pendingRequests.clear();
  for (const resolve of requests) resolve(granted);
}

export const useAIConsentStore = create<AIConsentState>((set, get) => ({
  status: "unknown",
  promptVisible: false,
  promptId: 0,
  setAccount(accountId) {
    if (get().accountId === accountId) return;
    resolveRequests(false);
    set({ accountId, status: "unknown", promptVisible: false, promptId: get().promptId + 1 });
  },
  respond(granted, promptId) {
    if (!get().promptVisible || get().promptId !== promptId) return;
    resolveRequests(granted);
    set({ status: granted ? "granted" : "declined", promptVisible: false });
  },
  revoke() {
    resolveRequests(false);
    set({ status: "declined", promptVisible: false, promptId: get().promptId + 1 });
  },
}));

export function hasAIConsent(accountId = useAIConsentStore.getState().accountId) {
  const state = useAIConsentStore.getState();
  return Boolean(accountId && state.accountId === accountId && state.status === "granted");
}

export async function ensureAIConsent(accountId = useAIConsentStore.getState().accountId) {
  const state = useAIConsentStore.getState();
  if (!accountId || state.accountId !== accountId) throw new AIConsentDeclinedError();
  if (hasAIConsent(accountId)) return;
  const granted = await new Promise<boolean>((resolve) => {
    pendingRequests.add(resolve);
    if (!state.promptVisible) {
      useAIConsentStore.setState({ promptVisible: true, promptId: state.promptId + 1 });
    }
  });
  if (!granted || !hasAIConsent(accountId)) throw new AIConsentDeclinedError();
}
