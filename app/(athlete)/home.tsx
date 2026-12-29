import { useUnitSystem } from "@/components/providers/UnitSystemProvider";
import { formatWeightForSystem } from "@/lib/resultWeightDisplay";
import { localDay, trainingWeek, shiftDay } from "@/lib/trainingCalendar";
import { TrainingPanel, PanelButton } from "@/components/ui/TrainingPanel";
import { useFocusEffect, useRouter } from "expo-router";
import { Sparkles } from "lucide-react-native";
import { useCallback, useContext, useRef, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { ActivityIndicator } from "react-native-paper";
import AthleteOnboardingModal from "@/components/athlete/AthleteOnboardingModal";
import WeeklyTrendsCard from "@/components/athlete/WeeklyTrendsCard";
import { TAB_BAR_CLEARANCE } from "@/components/navigation/AthleteTabBar";
import { AuthContext } from "@/components/providers/AuthProvider";
import { AppText } from "@/components/ui/AppText";
import { HButton } from "@/components/ui/HButton";
import { HCard } from "@/components/ui/HCard";
import { Screen } from "@/components/ui/Screen";
import { supabase } from "@/lib/supabase/client";
import { palette } from "@/lib/theme";

type Workout = {
  id: string;
  title: string;
  workout_type: string;
  body: string | null;
  hasLogged: boolean;
  program_id: string;
  scheduled_date: string;
  week_number: number | null;
  programName: string;
  duration: number;
};

type RecentResult = {
  id: string;
  workout_id: string;
  result_type: string;
  time_seconds: number | null;
  rounds: number | null;
  reps: number | null;
  weight_kg: number | null;
  count: number | null;
  scale: string;
  is_pr: boolean;
  created_at: string;
  workout: { title?: string; name?: string } | null;
  displayValue: string;
};

function greetingForHour(hour: number) {
  if (hour < 12) return "Morning";
  if (hour < 17) return "Afternoon";
  return "Evening";
}

export default function AthleteHomeScreen() {
  const { user } = useContext(AuthContext);
  return <AthleteHomeContent key={user?.id ?? "signed-out"} />;
}
function AthleteHomeContent() {
  const { system: displayUnits } = useUnitSystem();
  const router = useRouter();
  const { user, profile } = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [weeklyWorkouts, setWeeklyWorkouts] = useState<Workout[]>([]);
  const [selectedDay, setSelectedDay] = useState(localDay);
  const [hasProgram, setHasProgram] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const week = trainingWeek(selectedDay);
  const weekStart = week[0];
  const todaysWorkouts = weeklyWorkouts.filter(
    (workout) => workout.scheduled_date.slice(0, 10) === selectedDay,
  );
  const [recentResults, setRecentResults] = useState<RecentResult[]>([]);
  const [stats, setStats] = useState({
    workoutsThisWeek: 0,
    prsThisMonth: 0,
    currentStreak: 0,
  });

  const displayName = profile?.display_name || profile?.full_name || "friend";
  const firstName = displayName.split(" ")[0];

  const loadGeneration = useRef(0);

  const fetchData = useCallback(async () => {
    const generation = ++loadGeneration.current;
    const isCurrent = () => generation === loadGeneration.current;
    if (!user?.id) {
      setLoading(false);
      return;
    }

    try {
      const { data: entities } = await supabase
        .from("entities")
        .select("id")
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .throwOnError();
      const entityIds = entities.map((entity) => entity.id);
      const programs = entityIds.length
        ? (
            await supabase
              .from("programs")
              .select("id,name,duration_weeks")
              .in("entity_id", entityIds)
              .throwOnError()
          ).data
        : [];
      if (!isCurrent()) return;
      const workouts = programs.length
        ? (
            await supabase
              .from("program_workouts")
              .select(
                "id,program_id,title,workout_type,body,scheduled_date,week_number",
              )
              .in(
                "program_id",
                programs.map((program) => program.id),
              )
              .gte("scheduled_date", weekStart)
              .lt("scheduled_date", shiftDay(weekStart, 7))
              .or("is_reference.is.null,is_reference.eq.false")
              .order("scheduled_date")
              .throwOnError()
          ).data
        : [];

      const workoutIds = workouts.map((w) => w.id);
      const { data: userResults } = await supabase
        .from("workout_results")
        .select("workout_id")
        .eq("user_id", user.id)
        .in(
          "workout_id",
          workoutIds.length
            ? workoutIds
            : ["00000000-0000-0000-0000-000000000000"],
        )
        .is("deleted_at", null)
        .throwOnError();

      if (!isCurrent()) return;
      const { data: results } = await supabase
        .from("workout_results")
        .select(`
          id, workout_id, result_type, time_seconds, rounds, reps,
          weight_kg, count, scale, is_pr, created_at,
          workout:program_workouts (title)
        `)
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(5)
        .throwOnError();

      if (!isCurrent()) return;
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      const monthAgo = new Date();
      monthAgo.setMonth(monthAgo.getMonth() - 1);

      const { count: workoutsThisWeek } = await supabase
        .from("workout_results")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", weekAgo.toISOString())
        .is("deleted_at", null)
        .throwOnError();

      const { count: prsThisMonth } = await supabase
        .from("personal_records")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("achieved_at", monthAgo.toISOString())
        .throwOnError();

      if (!isCurrent()) return;
      if (
        workoutsThisWeek == null ||
        !Number.isFinite(workoutsThisWeek) ||
        prsThisMonth == null ||
        !Number.isFinite(prsThisMonth)
      ) {
        setLoadFailed(true);
        return;
      }

      // Publish only a complete snapshot, including confirmed logging status.
      const recent = results.map((r) => ({
        ...r,
        workout: Array.isArray(r.workout)
          ? (r.workout[0] ?? null)
          : r.workout,
        displayValue: formatResult(r),
      }));

      setHasProgram(programs.length > 0);
      const loggedIds = new Set(userResults.map((r) => r.workout_id));
      setWeeklyWorkouts(
        workouts.map((w) => ({
          ...w,
          programName:
            programs.find((program) => program.id === w.program_id)?.name ||
            "Training",
          duration: programs.find((program) => program.id === w.program_id)
            ?.duration_weeks,
          hasLogged: loggedIds.has(w.id),
        })),
      );

      setRecentResults(recent);
      setStats({ workoutsThisWeek, prsThisMonth, currentStreak: 0 });
      setLoadFailed(false);
    } catch {
      if (isCurrent()) setLoadFailed(true);
    } finally {
      if (isCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [user?.id, weekStart]);

  useFocusEffect(
    useCallback(() => {
      void fetchData();
      return () => { loadGeneration.current += 1; };
    }, [fetchData]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    return fetchData();
  };

  const todayLabel = new Date(selectedDay + "T12:00:00").toLocaleDateString(
    "en-US",
    {
      weekday: "long",
      month: "long",
      day: "numeric",
    },
  );
  const hello = greetingForHour(new Date().getHours());

  if (loading) {
    return (
      <Screen>
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={palette.blue} />
        </View>
      </Screen>
    );
  }

  const onboarding =
    user && profile?.id === user.id && profile.onboarding_completed !== true ? (
      <AthleteOnboardingModal ownerId={user.id} profile={profile} visible />
    ) : null;

  if (loadFailed) {
    return (
      <Screen>
        {onboarding}
        <View style={styles.scroll}>
          <AppText variant="headline">Couldn’t load training</AppText>
          <AppText>Try again to check your schedule and logged results.</AppText>
          <HButton label="Try again" loading={refreshing} onPress={onRefresh} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      {onboarding}

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={palette.blue}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.sectionHead}>
          <AppText variant="display">
            {selectedDay === localDay()
              ? "Today"
              : new Date(selectedDay + "T12:00:00").toLocaleDateString(
                  "en-US",
                  { weekday: "long" },
                )}
          </AppText>
          <Pressable
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => router.push("/(athlete)/programs/create")}
          >
            <AppText variant="label" color={palette.blue}>
              + New program
            </AppText>
          </Pressable>
        </View>
        <AppText>
          {hello}, {firstName} · {todayLabel}
        </AppText>
        <View style={styles.week}>
          {week.map((day) => {
            const selected = selectedDay === day;
            const sessions = weeklyWorkouts.filter(
              (workout) => workout.scheduled_date.slice(0, 10) === day,
            );
            const completed =
              sessions.length > 0 &&
              sessions.every((workout) => workout.hasLogged);
            const date = new Date(day + "T12:00:00");
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityLabel={
                  date.toDateString() +
                  ", " +
                  sessions.length +
                  " sessions" +
                  (completed ? ", logged" : "")
                }
                accessibilityState={{ selected }}
                onPress={() => setSelectedDay(day)}
                style={[
                  styles.day,
                  selected && { backgroundColor: palette.ink },
                ]}
              >
                <AppText
                  variant="bodySmall"
                  color={selected ? palette.white : palette.inkFaint}
                >
                  {date
                    .toLocaleDateString("en-US", { weekday: "short" })
                    .slice(0, 2)}
                </AppText>
                <AppText
                  variant="title"
                  color={selected ? palette.white : palette.ink}
                >
                  {date.getDate()}
                </AppText>
                <View
                  style={[
                    styles.dot,
                    {
                      backgroundColor: completed
                        ? selected
                          ? "#8BF2DC"
                          : palette.green
                        : sessions.length
                          ? selected
                            ? "#BAB2FF"
                            : palette.blue
                          : "transparent",
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
        {todaysWorkouts.length === 0 ? (
          <TrainingPanel
            caption={hasProgram ? "Schedule" : "Halteres"}
            title={
              hasProgram ? "No session scheduled" : "Build your first cycle"
            }
            summary={
              hasProgram
                ? "Choose another day above or open your program to adjust your schedule."
                : "Choose your goal, equipment and training days. Adjust any workout as you go."
            }
          >
            <PanelButton
              label={hasProgram ? "View programs" : "Create program"}
              onPress={() =>
                router.push(
                  hasProgram
                    ? "/(athlete)/programs"
                    : "/(athlete)/programs/create",
                )
              }
            />
          </TrainingPanel>
        ) : (
          todaysWorkouts.map((workout) => (
            <TrainingPanel
              key={workout.id}
              caption={[
                workout.programName,
                workout.week_number && workout.duration
                  ? "Week " + workout.week_number + " of " + workout.duration
                  : null,
                workout.hasLogged ? "Logged" : workout.workout_type,
              ]
                .filter(Boolean)
                .join(" · ")}
              title={workout.title || "Training session"}
              summary={workout.body?.replace(/[*#_]/g, "").trim()}
            >
              <PanelButton
                label={workout.hasLogged ? "View result" : "Open workout"}
                onPress={() => router.push(`/(athlete)/workout/${workout.id}`)}
              />
              <Pressable
                style={styles.adapt}
                accessibilityRole="button"
                onPress={() =>
                  router.push(
                    `/(athlete)/programs/${workout.program_id}/workout/${workout.id}?adapt=true`,
                  )
                }
              >
                <Sparkles size={18} color="#A0F8E0" />
                <AppText variant="title" color="white">
                  Adapt with AI
                </AppText>
              </Pressable>
            </TrainingPanel>
          ))
        )}
        <View style={styles.stamps}>
          <Stamp
            value={stats.workoutsThisWeek}
            label="Logs · 7 days"
            color={palette.blue}
          />
          <Stamp
            value={stats.prsThisMonth}
            label="PRs · month"
            color={palette.green}
          />
        </View>
        <WeeklyTrendsCard />
        <View style={[styles.sectionHead, { marginTop: 28 }]}>
          <AppText variant="headline">Recent results</AppText>
          <AppText
            variant="label"
            color={palette.blue}
            onPress={() => router.push("/(athlete)/history")}
          >
            Full log
          </AppText>
        </View>

        {recentResults.length === 0 ? (
          <HCard>
            <AppText variant="title">No results yet</AppText>
            <AppText variant="body" style={styles.cardBody}>
              Your latest scores and personal records will appear here.
            </AppText>
          </HCard>
        ) : (
          <HCard padded={false}>
            {recentResults.map((result, idx) => (
              <View
                key={result.id}
                style={[
                  styles.logRow,
                  idx < recentResults.length - 1 && styles.logBorder,
                ]}
              >
                <View style={styles.logLeft}>
                  <AppText
                    variant="title"
                    onPress={() =>
                      router.push(`/(athlete)/workout/${result.workout_id}`)
                    }
                  >
                    {result.workout?.title || "Workout"}
                    {result.is_pr ? "  ·  PR" : ""}
                  </AppText>
                  <AppText variant="bodySmall">
                    {new Date(result.created_at).toLocaleDateString()}
                  </AppText>
                </View>
                <View style={styles.logRight}>
                  <AppText variant="title">{result.result_type === "weight" ? formatWeightForSystem(result.weight_kg, displayUnits, result.displayValue) : result.displayValue}</AppText>
                  <AppText variant="eyebrow">{result.scale}</AppText>
                </View>
              </View>
            ))}
          </HCard>
        )}
      </ScrollView>
    </Screen>
  );
}

function Stamp({
  value,
  label,
  color,
}: {
  value: number;
  label: string;
  color: string;
}) {
  return (
    <View style={[styles.stamp, { borderColor: palette.rule }]}>
      <AppText variant="stat" color={color}>
        {value}
      </AppText>
      <AppText variant="eyebrow" style={{ color }}>
        {label}
      </AppText>
    </View>
  );
}

function formatResult(result: {
  result_type: string;
  time_seconds: number | null;
  rounds: number | null;
  reps: number | null;
  weight_kg: number | null;
  count: number | null;
}) {
  switch (result.result_type) {
    case "time": {
      if (!result.time_seconds) return "—";
      const mins = Math.floor(result.time_seconds / 60);
      const secs = result.time_seconds % 60;
      return `${mins}:${secs.toString().padStart(2, "0")}`;
    }
    case "rounds_reps":
      return `${result.rounds || 0} + ${result.reps || 0}`;
    case "weight":
      return `${result.weight_kg || 0} kg`;
    default:
      return `${result.count || 0}`;
  }
}

const styles = StyleSheet.create({
  week: { flexDirection: "row", marginVertical: 6 },
  day: {
    flex: 1,
    borderRadius: 16,
    alignItems: "center",
    paddingVertical: 10,
    gap: 4,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  adapt: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
  },
  loading: { flex: 1, justifyContent: "center", alignItems: "center" },
  scroll: {
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: TAB_BAR_CLEARANCE,
    gap: 12,
  },
  header: { marginBottom: 8 },
  hello: { marginTop: 6, marginBottom: 6 },
  stamps: { flexDirection: "row", gap: 10, marginBottom: 4 },
  stamp: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: palette.paperElevated,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 8,
    marginBottom: 4,
  },
  workoutTitle: { marginTop: 4 },
  cardBody: { marginTop: 8 },
  cardCta: { marginTop: 16 },
  doneRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  logRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
  },
  logBorder: {
    borderBottomWidth: 1,
    borderBottomColor: palette.rule,
  },
  logLeft: { flex: 1, paddingRight: 12 },
  logRight: { alignItems: "flex-end" },
});
