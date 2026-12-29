import { useState, useCallback, useContext, useEffect, useRef } from "react";
import { apiClient } from "@/lib/api/client";
import { AuthContext } from "@/components/providers/AuthProvider";

type UpdateProfileData = {
  display_name?: string;
  squat_1rm?: number | string;
  deadlift_1rm?: number | string;
  bench_1rm?: number | string;
  mile_time?: string;
  weight_kg?: number | string;
  height_cm?: number | string;
  onboarding_completed?: boolean;
};

type UpdateProfileResponse = {
  success: boolean;
  data?: any;
  error?: string;
};

export function useAthleteProfile() {
  const { refetchProfile } = useContext(AuthContext);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const updateProfile = useCallback(
    async (data: UpdateProfileData, expectedUserId: string) => {
      if (!mounted.current) return { success: false };
      if (inFlight.current) return { success: false, busy: true };
      inFlight.current = true;
      setLoading(true);
      setError(null);

      try {
        if (!expectedUserId) throw new Error("Account unavailable. Close and try again.");
        const response = await apiClient.post<UpdateProfileResponse>(
          "/api/athlete/update-profile",
          data, expectedUserId
        );

        if (!mounted.current) return { success: false };
        if (response.success) {
          const confirmation = await refetchProfile();
          if (!mounted.current) return { success: false };
          if (
            !confirmation?.isCurrent() ||
            confirmation.profile.id !== expectedUserId ||
            (data.onboarding_completed === true && confirmation.profile.onboarding_completed !== true)
          ) {
            const confirmationError = "Could not confirm your changes. Please try again.";
            setError(confirmationError);
            return { success: false, error: confirmationError };
          }
          return { success: true, data: response.data };
        } else {
          setError(response.error || "Failed to update profile");
          return { success: false, error: response.error };
        }
      } catch (err) {
        if (!mounted.current) return { success: false };
        const errorMessage = err instanceof Error ? err.message : "Failed to update profile";
        setError(errorMessage);
        return { success: false, error: errorMessage };
      } finally {
        inFlight.current = false;
        if (mounted.current) setLoading(false);
      }
    },
    [refetchProfile]
  );

  return {
    updateProfile,
    loading,
    error,
  };
}
