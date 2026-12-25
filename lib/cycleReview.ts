type Score = {
  workout_id: string;
  result_type: string;
  time_seconds: number | null;
  rounds: number | null;
  reps: number | null;
  weight_kg: number | null;
  count: number | null;
  scale: string | null;
  is_pr: boolean | null;
  created_at: string;
};

export function reviewCycle(
  workouts: { id: string; title: string | null }[],
  results: Score[],
) {
  const titles = new Map(
    workouts.map((workout) => [workout.id, workout.title]),
  );
  const latest = new Map<string, Score>();
  for (const score of results) {
    if (!titles.has(score.workout_id)) continue;
    const previous = latest.get(score.workout_id);
    if (!previous || previous.created_at < score.created_at)
      latest.set(score.workout_id, score);
  }
  if (!latest.size) return null;
  const sessions = Array.from(latest.values()).sort((left, right) =>
    right.created_at.localeCompare(left.created_at),
  );
  const records = sessions.filter((session) => session.is_pr).length;
  const summary =
    latest.size +
    " of " +
    workouts.length +
    " sessions logged · " +
    records +
    " PRs";
  const suggestion =
    latest.size / workouts.length < 0.7
      ? "Start with a schedule you can repeat. Keep the main lifts and make extra volume optional."
      : records
        ? "Repeat your benchmark sessions and build gradually from your recorded results."
        : "Keep one benchmark each week so you can compare results across cycles.";
  const details = sessions.slice(0, 12).map((session) => {
    const score =
      session.result_type === "weight" && session.weight_kg != null
        ? session.weight_kg + " kg"
        : session.result_type === "time" && session.time_seconds != null
          ? session.time_seconds + " seconds"
          : session.result_type === "rounds_reps"
            ? [session.rounds ?? 0, "rounds +", session.reps ?? 0, "reps"].join(
                " ",
              )
            : session.count != null
              ? String(session.count)
              : "logged";
    return [
      session.created_at.slice(0, 10),
      titles.get(session.workout_id),
      score,
      session.scale,
      session.is_pr ? "PR" : null,
    ]
      .filter(Boolean)
      .join(" · ");
  });
  return {
    summary,
    suggestion,
    reference: [
      summary,
      suggestion,
      "Use these recent results as context. Unlogged sessions are unknown.",
      ...details,
    ].join("\n"),
  };
}
