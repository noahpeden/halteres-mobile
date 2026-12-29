import { useAIConsentStore } from "@/lib/ai/aiConsent";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { supabase } from "@/lib/supabase/client";

// Types
type UserRole = "coach" | "athlete";

const PROFILE_READ_TIMEOUT_MS = 15000;

type ProfileOwner = { userId: string; generation: number };
type ProfileIssue = "missing" | "failed" | null;
type ProfileConfirmation = { profile: Profile; isCurrent: () => boolean };

type Profile = {
  id: string;
  role: UserRole;
  display_name: string | null;
  full_name: string | null;
  profile_photo_url: string | null;
  notification_preferences: Record<string, boolean> | null;
  onboarding_completed: boolean;
  // Athlete metrics
  bench_1rm: number | null;
  squat_1rm: number | null;
  deadlift_1rm: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  mile_time: string | null;
  gender: string | null;
  recovery_score: number | null;
  injury_history: string | null;
};

type AthleteMetrics = {
  bench_1rm: number | null;
  squat_1rm: number | null;
  deadlift_1rm: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  mile_time: string | null;
  gender: string | null;
  recovery_score: number | null;
  injury_history: string | null;
};

type AuthContextType = {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, role?: UserRole) => Promise<void>;
  signOut: () => Promise<void>;
  // Profile
  profile: Profile | null;
  loadingProfile: boolean;
  profileIssue: ProfileIssue;
  profileGeneration: number;
  refetchProfile: () => Promise<ProfileConfirmation | null>;
  // Role
  role: UserRole;
  isAthlete: boolean;
  // Athlete metrics
  athleteMetrics: AthleteMetrics | null;
};

export const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  isLoading: true,
  signIn: async () => {},
  signUp: async () => {},
  signOut: async () => {},
  profile: null,
  loadingProfile: true,
  profileIssue: null,
  profileGeneration: 0,
  refetchProfile: async () => null,
  role: "athlete",
  isAthlete: true,
  athleteMetrics: null,
});

export function AuthProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const user = session?.user ?? null;
  const [isLoading, setIsLoading] = useState(true);
  const [profileOwner, setProfileOwner] = useState<ProfileOwner | null>(null);
  const profileOwnerRef = useRef<ProfileOwner | null>(null);
  const [profileState, setProfileState] = useState<Profile | null>(null);
  const profile = profileState && profileState.id === user?.id ? profileState : null;
  const generationRef = useRef(0);
  const profileRequestRef = useRef<AbortController | null>(null);
  const [profileIssue, setProfileIssue] = useState<ProfileIssue>(null);
  const loadingProfile = !!user && !profile && !profileIssue;

  const fetchProfile = useCallback(async (owner: ProfileOwner): Promise<ProfileConfirmation | null> => {
    if (profileOwnerRef.current !== owner) return null;
    profileRequestRef.current?.abort();
    const request = new AbortController();
    profileRequestRef.current = request;
    const isLatest = () => profileOwnerRef.current === owner && profileRequestRef.current === request;
    const isCurrent = () => isLatest() && !request.signal.aborted;
    setProfileIssue(null);
    const interrupted = new Promise<null>((resolve) => {
      request.signal.addEventListener("abort", () => resolve(null), { once: true });
    });
    const timeout = setTimeout(() => request.abort(), PROFILE_READ_TIMEOUT_MS);
    try {
      const query = supabase
        .from("profiles")
        .select("id, role, display_name, full_name, profile_photo_url, notification_preferences, onboarding_completed, bench_1rm, squat_1rm, deadlift_1rm, weight_kg, height_cm, mile_time, gender, recovery_score, injury_history")
        .eq("id", owner.userId)
        .abortSignal(request.signal)
        .maybeSingle();
      const result = await Promise.race([query, interrupted]);
      if (!isLatest()) return null;
      if (!result || request.signal.aborted || result.error) {
        setProfileIssue("failed");
        return null;
      }
      if (!result.data || result.data.id !== owner.userId) {
        setProfileIssue(result.data ? "failed" : "missing");
        return null;
      }
      const refreshedProfile = result.data as Profile;
      setProfileState(refreshedProfile);
      return { profile: refreshedProfile, isCurrent };
    } catch {
      if (isLatest()) setProfileIssue("failed");
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let authEventSeen = false;
    const applySession = (nextSession: Session | null) => {
      const nextId = nextSession?.user.id ?? null;
      if ((profileOwnerRef.current?.userId ?? null) !== nextId) {
        profileRequestRef.current?.abort();
        profileRequestRef.current = null;
        // Cached programs and clients belong to the previous account.
        queryClient.clear();
        profileOwnerRef.current = nextId ? { userId: nextId, generation: ++generationRef.current } : null;
        setProfileOwner(profileOwnerRef.current);
        setProfileState(null);
        setProfileIssue(null);
      }
      useAIConsentStore.getState().setAccount(nextSession?.user.id);
      setSession(nextSession);
      setIsLoading(false);
      if (profileOwnerRef.current) void fetchProfile(profileOwnerRef.current);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      authEventSeen = true;
      applySession(nextSession);
    });
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active && !authEventSeen) applySession(session);
    }).catch(() => {
      if (active && !authEventSeen) applySession(null);
    });
    return () => {
      active = false;
      profileOwnerRef.current = null;
      profileRequestRef.current?.abort();
      profileRequestRef.current = null;
      subscription.unsubscribe();
    };
  }, [fetchProfile, queryClient]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
  };

  const signUp = async (
    email: string,
    password: string,
    role: UserRole = "athlete",
  ) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { role }, // Store role in user metadata for trigger
      },
    });
    if (error) throw error;

    if (data.user) {
      // Check if profile was created by trigger
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", data.user.id)
        .maybeSingle();

      if (!existingProfile) {
        // Profile wasn't created by trigger — match handle_new_user athlete path.
        // Beta is free: do not write trial dates, generation credits, or Stripe status.
        console.log("Profile missing for user, creating fallback profile");

        const profileData = {
          id: data.user.id,
          role,
          is_active: true,
          onboarding_completed: false,
        };

        const { error: insertError } = await supabase
          .from("profiles")
          .insert([profileData]);

        if (insertError) {
          console.error("Error creating fallback profile:", insertError);
        } else {
          console.log("Fallback profile created for role:", role);
        }
      } else {
        // Profile exists, just update the role if needed
        await supabase.from("profiles").update({ role }).eq("id", data.user.id);
      }
    }
  };

  const signOut = async () => {
    useAIConsentStore.getState().revoke();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  // Derived values
  const isAthlete = true;

  const contextValue = useMemo(
    () => ({
      user,
      session,
      isLoading,
      signIn,
      signUp,
      signOut,
      // Profile
      profile,
      loadingProfile,
      profileIssue,
      profileGeneration: profileOwner?.generation ?? 0,
      refetchProfile: () =>
        profileOwner ? fetchProfile(profileOwner) : Promise.resolve(null),
      // Role
      role: (profile?.role || "athlete") as UserRole,
      isAthlete,
      // Athlete metrics
      athleteMetrics: {
        bench_1rm: profile?.bench_1rm ?? null,
        squat_1rm: profile?.squat_1rm ?? null,
        deadlift_1rm: profile?.deadlift_1rm ?? null,
        weight_kg: profile?.weight_kg ?? null,
        height_cm: profile?.height_cm ?? null,
        mile_time: profile?.mile_time ?? null,
        gender: profile?.gender ?? null,
        recovery_score: profile?.recovery_score ?? null,
        injury_history: profile?.injury_history ?? null,
      },
    }),
    [
      user,
      session,
      isLoading,
      profile,
      loadingProfile,
      profileIssue,
      profileOwner,
      fetchProfile,
      isAthlete,
    ],
  );

  return (
    <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>
  );
}
