import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase/client";
import { reviewCycle } from "@/lib/cycleReview";
import { localDay } from "@/lib/trainingCalendar";

export function useCycleReview(userId?: string, programId?: string) {
  return useQuery({
    queryKey: ["cycle-review", userId, programId, localDay()],
    enabled: Boolean(userId && programId),
    staleTime: 0,
    queryFn: async () => {
      if (!userId || !programId) return null;
      const { data: workouts } = await supabase
        .from("program_workouts")
        .select("id,title")
        .eq("program_id", programId)
        .is("deleted_at", null)
        .or("is_reference.is.null,is_reference.eq.false")
        .lte("scheduled_date", localDay() + "T23:59:59.999Z")
        .throwOnError();
      if (!workouts.length) return null;
      const { data: results } = await supabase
        .from("workout_results")
        .select(
          "workout_id,result_type,time_seconds,rounds,reps,weight_kg,count,scale,is_pr,created_at,workout:program_workouts!inner(program_id)",
        )
        .eq("user_id", userId)
        .eq("workout.program_id", programId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .throwOnError();
      return reviewCycle(workouts, results);
    },
  });
}
