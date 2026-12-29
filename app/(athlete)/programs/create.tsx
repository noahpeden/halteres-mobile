import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { usePrograms } from "@/hooks/usePrograms";
import { useCycleReview } from "@/hooks/useCycleReview";
import { localDay, shiftDay } from "@/lib/trainingCalendar";
import { ArrowLeft } from "lucide-react-native";
import { useContext, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { SegmentedButtons, Switch, TextInput } from "react-native-paper";
import Animated, { FadeInDown } from "react-native-reanimated";
import { AuthContext } from "@/components/providers/AuthProvider";
import { AppText } from "@/components/ui/AppText";
import { HButton } from "@/components/ui/HButton";
import { Screen } from "@/components/ui/Screen";
import { useClients, useCreateClient } from "@/hooks/useClients";
import { useCreateProgram } from "@/hooks/usePrograms";

import { palette } from "@/lib/theme";
import {
  type ProgramInput,
  programSchema,
} from "@/lib/validations/program.schema";

export default function CreateProgramScreen() {
  const router = useRouter();
  const { profile, user, role } = useContext(AuthContext);
  const createProgram = useCreateProgram();
  const createClient = useCreateClient();
  const {
    data: clients,
    isLoading: loadingClients,
    error: clientError,
  } = useClients();
  const {
    data: programs,
    isLoading: loadingPrograms,
    error: programError,
  } = usePrograms();
  const [mode, setMode] = useState(role === "coach" ? "coach" : "athlete");
  const [groupName, setGroupName] = useState("");
  const [includeResults, setIncludeResults] = useState(false);
  const coaching = mode === "coach";
  const selfName = profile?.display_name || profile?.full_name || "Self";
  const personalClients =
    clients?.filter((client) => client.type === "CLIENT") || [];
  const owner = coaching
    ? clients?.find(
        (client) => client.type === "CLASS" && client.name === groupName.trim(),
      )
    : (personalClients.find((client) => client.name === selfName) ??
      (personalClients.length === 1 ? personalClients[0] : undefined));
  const cycles =
    programs?.filter((program) => owner && program.entity_id === owner.id) ??
    [];
  const previous = cycles
    .filter(
      (program) =>
        program.calendar_data?.start_date &&
        program.calendar_data.start_date.slice(0, 10) <= localDay(),
    )
    .sort((left, right) =>
      (right.calendar_data?.start_date ?? "").localeCompare(
        left.calendar_data?.start_date ?? "",
      ),
    )[0];
  const lastDay = cycles
    .map((program) => program.calendar_data?.end_date?.slice(0, 10) ?? "")
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
    .sort()
    .pop();
  const startDay =
    lastDay && lastDay >= localDay() ? shiftDay(lastDay, 1) : localDay();
  const review = useCycleReview(user?.id, coaching ? undefined : previous?.id);
  // A failed refresh keeps old data; do not show it or send it to generation.
  const reviewData = review.isError ? undefined : review.data;
  const [isLoading, setIsLoading] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ProgramInput>({
    resolver: zodResolver(programSchema),
    defaultValues: {
      name: "",
      description: "",
      duration_weeks: 8,
      client_id: "self",
      gym_id: null,
    },
  });

  const onSubmit = async (data: ProgramInput) => {
    try {
      setIsLoading(true);
      if (coaching && !groupName.trim())
        throw new Error("Name the group to continue.");
      if (clientError || programError)
        throw new Error(
          "Could not load existing programs. Reopen this screen to retry.",
        );
      const entity =
        owner ??
        (await createClient.mutateAsync({
          name: coaching ? groupName.trim() : selfName,
          type: coaching ? "CLASS" : "CLIENT",
        }));
      const result = await createProgram.mutateAsync({
        ...data,
        client_id: entity.id,
        start_date: startDay,
        recent_training_history:
          !coaching && includeResults ? reviewData?.reference : undefined,
        description: coaching
          ? ["Plan for a coached group with scaling options.", data.description]
              .filter(Boolean)
              .join(" ")
          : data.description,
        gym_id: null,
      });

      if (result && typeof result === "object" && "id" in result) {
        router.replace(`/(athlete)/programs/${result.id}`);
      } else {
        router.back();
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create program";
      Alert.alert("Error", message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Screen notebook={false} edges={["top"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.back}>
            <ArrowLeft size={22} color={palette.ink} />
          </Pressable>
          <AppText variant="title">New program</AppText>
          <View style={styles.back} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            entering={FadeInDown.duration(280)}
            style={styles.hero}
          >
            <AppText variant="display" style={styles.heroTitle}>
              Who’s training?
            </AppText>
            <SegmentedButtons
              value={mode}
              onValueChange={(value) => {
                setMode(value);
                setIncludeResults(false);
              }}
              buttons={[
                { value: "athlete", label: "I’m an athlete" },
                { value: "coach", label: "I’m a coach" },
              ]}
            />
            {coaching ? (
              <TextInput
                style={styles.input}
                mode="outlined"
                label="Group name"
                value={groupName}
                onChangeText={setGroupName}
              />
            ) : null}
            <AppText style={{ marginTop: 14 }}>
              Starts {new Date(startDay + "T12:00:00").toLocaleDateString()}.
              You can change dates and equipment on the next screen.
            </AppText>
            {!coaching && reviewData ? (
              <View
                style={{
                  marginTop: 16,
                  padding: 16,
                  gap: 8,
                  borderRadius: 16,
                  backgroundColor: palette.blueWash,
                }}
              >
                <AppText variant="title">{previous?.name}</AppText>
                <AppText variant="label">{reviewData.summary}</AppText>
                <AppText>{reviewData.suggestion}</AppText>
                <View
                  style={{
                    flexDirection: "row",
                    gap: 10,
                    alignItems: "center",
                  }}
                >
                  <AppText style={{ flex: 1 }}>
                    Include up to 12 recent scores in this program’s AI
                    reference material
                  </AppText>
                  <Switch
                    accessibilityLabel="Include prior results"
                    value={includeResults}
                    onValueChange={setIncludeResults}
                  />
                </View>
              </View>
            ) : null}
            {!coaching && review.isError ? (
              <AppText>
                Previous results unavailable. You can still create a cycle.
              </AppText>
            ) : null}
          </Animated.View>

          <Animated.View
            entering={FadeInDown.duration(280).delay(80)}
            style={styles.form}
          >
            <Controller
              control={control}
              name="name"
              render={({ field: { onChange, onBlur, value } }) => (
                <View>
                  <TextInput
                    label="Program name"
                    placeholder="e.g. Spring strength, garage days"
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    error={!!errors.name}
                    autoCapitalize="sentences"
                    mode="outlined"
                    style={styles.input}
                  />
                  {errors.name ? (
                    <AppText
                      variant="bodySmall"
                      color={palette.error}
                      style={styles.err}
                    >
                      {errors.name.message}
                    </AppText>
                  ) : null}
                </View>
              )}
            />
            <Controller
              control={control}
              name="duration_weeks"
              render={({ field: { value, onChange } }) => (
                <View style={{ gap: 8, marginVertical: 8 }}>
                  <AppText variant="label">Cycle length in weeks</AppText>
                  <SegmentedButtons
                    value={String(value)}
                    onValueChange={(duration) => onChange(Number(duration))}
                    buttons={[4, 8, 12].map((duration) => ({
                      value: String(duration),
                      label: String(duration),
                    }))}
                  />
                </View>
              )}
            />
            <Controller
              control={control}
              name="description"
              render={({ field: { onChange, onBlur, value } }) => (
                <TextInput
                  label="Training goals (optional)"
                  placeholder="Bodybuilding, running, strength, mixed training…"
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  multiline
                  numberOfLines={4}
                  mode="outlined"
                  style={[styles.input, styles.area]}
                />
              )}
            />
          </Animated.View>

          <Animated.View
            entering={FadeInDown.duration(280).delay(160)}
            style={styles.actions}
          >
            <HButton
              label={isLoading ? "Creating…" : "Set up training days"}
              onPress={handleSubmit(onSubmit)}
              loading={isLoading}
              disabled={loadingClients || loadingPrograms || !user || isLoading}
              tone="orange"
            />
            <HButton
              label="Cancel"
              onPress={() => router.back()}
              tone="ghost"
            />
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: palette.rule,
  },
  back: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { padding: 22, paddingBottom: 40 },
  hero: { marginBottom: 22 },
  heroTitle: { marginBottom: 8 },
  form: {
    backgroundColor: palette.paperElevated,
    borderRadius: 22,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(26, 35, 50, 0.05)",
  },
  input: { backgroundColor: palette.paperElevated },
  area: { minHeight: 110 },
  err: { marginTop: 4, marginLeft: 4 },
  actions: { gap: 10, marginTop: 22 },
});
