import { Check } from "lucide-react-native";
import { useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import {
  Button,
  ProgressBar,
  Surface,
  Text,
  TextInput,
} from "react-native-paper";
import { useAthleteProfile } from "@/hooks/useAthleteProfile";
import { palette } from "@/lib/theme";
import { prepareProfileEdit } from "@/lib/profileEdit";
import { useUnitSystem } from "@/components/providers/UnitSystemProvider";
import { measurementLabel, type UnitSystem } from "@/lib/measurements";
import { makeProfileMeasurementDrafts, editProfileMeasurementDraft, switchProfileMeasurementDrafts, prepareProfileMeasurementDrafts } from "@/lib/profileMeasurementDraft";

type Profile = {
  display_name?: string | null;
  full_name?: string | null;
  squat_1rm?: number | null;
  deadlift_1rm?: number | null;
  bench_1rm?: number | null;
  mile_time?: string | null;
  weight_kg?: number | null;
  height_cm?: number | null;
};

type Props = {
  ownerId: string;
  profile?: Profile | null;
  gymName?: string;
  visible: boolean;
};

const ONBOARDING_STEPS = [
  { id: "welcome", title: "Welcome" },
  { id: "profile", title: "Profile" },
  { id: "metrics", title: "Metrics" },
  { id: "complete", title: "Ready!" },
];

export default function AthleteOnboardingModal({
  ownerId,
  profile,
  gymName: _gymName,
  visible,
}: Props) {
  const { updateProfile, loading: saving, error: saveError } = useAthleteProfile();
  const [currentStep, setCurrentStep] = useState(0);
  const [formData, setFormData] = useState({
    display_name: profile?.display_name || profile?.full_name || "",
    squat_1rm: profile?.squat_1rm?.toString() || "",
    deadlift_1rm: profile?.deadlift_1rm?.toString() || "",
    bench_1rm: profile?.bench_1rm?.toString() || "",
    mile_time: profile?.mile_time || "",
    weight_kg: profile?.weight_kg?.toString() || "",
    height_cm: profile?.height_cm?.toString() || "",
  });

  const [initialFormData] = useState(formData);
  const [validationError, setValidationError] = useState<string | null>(null);
  const { system: preferredUnits, setSystem: savePreferredUnits } = useUnitSystem();
  const [measurementUnits, setMeasurementUnits] = useState<UnitSystem>(preferredUnits ?? "imperial");
  const [measurementDrafts, setMeasurementDrafts] = useState(() => makeProfileMeasurementDrafts(initialFormData, measurementUnits));

  const switchUnits = (next: UnitSystem) => {
    if (!measurementDrafts) return;
    const switched = switchProfileMeasurementDrafts(measurementDrafts, next);
    if (!switched) {
      setValidationError("Fix invalid measurements before changing units.");
      return;
    }
    setMeasurementDrafts(switched);
    setMeasurementUnits(next);
    setValidationError(null);
    void savePreferredUnits(next);
  };

  const validate = () => {
    if (!formData.display_name.trim()) {
      setValidationError("Enter a display name.");
      return { ok: false as const, field: "display_name" as const, reason: "blank" as const };
    }
    const base = prepareProfileEdit(initialFormData, formData);
    const measurement = measurementDrafts ? prepareProfileMeasurementDrafts(measurementDrafts) : { ok: true as const, update: {} };
    const result = !base.ok ? base : !measurement.ok ? measurement : { ok: true as const, update: { ...base.update, ...measurement.update } };
    setValidationError(result.ok ? null : result.reason === "number"
      ? "Enter a positive number for each changed measurement."
      : "Blank edits cannot clear saved values. Restore or enter a new value.");
    return result;
  };

  const handleNext = () => {
    if (currentStep > 0 && validate().ok === false) return;
    if (currentStep < ONBOARDING_STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleComplete = async () => {
    const validation = validate();
    if (validation.ok === false) {
      setCurrentStep(validation.field === "display_name" ? 1 : 2);
      return;
    }
    await updateProfile({
      display_name: formData.display_name,
      mile_time: formData.mile_time,
      ...validation.update,
      onboarding_completed: true,
    }, ownerId);
  };

  const renderStep = () => {
    switch (ONBOARDING_STEPS[currentStep].id) {
      case "welcome":
        return (
          <View style={styles.stepContent}>
            <Text style={styles.welcomeEmoji}>◎</Text>
            <Text variant="headlineMedium" style={styles.welcomeTitle}>
              Welcome to Halteres
            </Text>
            <Text variant="bodyMedium" style={styles.welcomeText}>
              Build your training cycle around your goals, schedule and
              equipment.
            </Text>

            <Surface style={styles.featuresCard} elevation={1}>
              <Text variant="titleSmall" style={styles.featuresTitle}>
                How it works
              </Text>
              <View style={styles.featureRow}>
                <Check size={18} color={palette.green} />
                <Text variant="bodyMedium" style={styles.featureText}>
                  See your sessions for the week
                </Text>
              </View>
              <View style={styles.featureRow}>
                <Check size={18} color={palette.green} />
                <Text variant="bodyMedium" style={styles.featureText}>
                  Adjust any workout with AI
                </Text>
              </View>
              <View style={styles.featureRow}>
                <Check size={18} color={palette.green} />
                <Text variant="bodyMedium" style={styles.featureText}>
                  Log results for your next cycle
                </Text>
              </View>
            </Surface>
          </View>
        );

      case "profile":
        return (
          <View style={styles.stepContent}>
            <Text variant="titleLarge" style={styles.stepTitle}>
              Set Up Your Profile
            </Text>
            <Text variant="bodyMedium" style={styles.stepSubtitle}>
              Choose a display name for your training
            </Text>

            <TextInput
              label="Display Name"
              value={formData.display_name}
              onChangeText={(text) =>
                setFormData({ ...formData, display_name: text })
              }
              mode="outlined"
              style={styles.input}
            />
            <Text variant="bodySmall" style={styles.inputHint}>
              This is how your name appears in the app
            </Text>
          </View>
        );

      case "metrics":
        return (
          <ScrollView
            style={styles.stepContent}
            showsVerticalScrollIndicator={false}
          >
            <Text variant="titleLarge" style={styles.stepTitle}>
              Your Baseline Metrics
            </Text>
            <Text variant="bodyMedium" style={styles.stepSubtitle}>
              Optional: Add your current PRs to personalize your experience
            </Text>

            <Text variant="titleSmall">Units</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button mode={measurementUnits === "metric" ? "contained" : "outlined"} disabled={!measurementDrafts || saving} accessibilityState={{ selected: measurementUnits === "metric" }} onPress={() => switchUnits("metric")}>Metric (kg, cm)</Button>
            <Button mode={measurementUnits === "imperial" ? "contained" : "outlined"} disabled={!measurementDrafts || saving} accessibilityState={{ selected: measurementUnits === "imperial" }} onPress={() => switchUnits("imperial")}>Imperial (lb, in)</Button>
          </View>
          {!measurementDrafts && <Text accessibilityRole="alert">Measurements are unavailable. You can add them later in your profile.</Text>}
          <View style={styles.metricsGrid}>
              <View style={styles.metricField}>
                <TextInput
                  label={"Squat 1RM (" + measurementLabel("weight", measurementUnits) + ")"}
                  value={measurementDrafts?.squat_1rm.current.text ?? ""}
                  editable={!!measurementDrafts && !saving}
                  onChangeText={(text) =>
                    setMeasurementDrafts((drafts) => drafts ? editProfileMeasurementDraft(drafts, "squat_1rm", text) : null)
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.metricInput}
                />
              </View>
              <View style={styles.metricField}>
                <TextInput
                  label={"Deadlift 1RM (" + measurementLabel("weight", measurementUnits) + ")"}
                  value={measurementDrafts?.deadlift_1rm.current.text ?? ""}
                  editable={!!measurementDrafts && !saving}
                  onChangeText={(text) =>
                    setMeasurementDrafts((drafts) => drafts ? editProfileMeasurementDraft(drafts, "deadlift_1rm", text) : null)
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.metricInput}
                />
              </View>
              <View style={styles.metricField}>
                <TextInput
                  label={"Bench 1RM (" + measurementLabel("weight", measurementUnits) + ")"}
                  value={measurementDrafts?.bench_1rm.current.text ?? ""}
                  editable={!!measurementDrafts && !saving}
                  onChangeText={(text) =>
                    setMeasurementDrafts((drafts) => drafts ? editProfileMeasurementDraft(drafts, "bench_1rm", text) : null)
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.metricInput}
                />
              </View>
              <View style={styles.metricField}>
                <TextInput
                  label="Mile Time"
                  value={formData.mile_time}
                  onChangeText={(text) =>
                    setFormData({ ...formData, mile_time: text })
                  }
                  mode="outlined"
                  placeholder="e.g. 7:30"
                  style={styles.metricInput}
                />
              </View>
            </View>

            <Text variant="titleSmall" style={styles.sectionLabel}>
              Body Metrics
            </Text>
            <View style={styles.metricsGrid}>
              <View style={styles.metricField}>
                <TextInput
                  label={"Weight (" + measurementLabel("weight", measurementUnits) + ")"}
                  value={measurementDrafts?.weight_kg.current.text ?? ""}
                  editable={!!measurementDrafts && !saving}
                  onChangeText={(text) =>
                    setMeasurementDrafts((drafts) => drafts ? editProfileMeasurementDraft(drafts, "weight_kg", text) : null)
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.metricInput}
                />
              </View>
              <View style={styles.metricField}>
                <TextInput
                  label={"Height (" + measurementLabel("height", measurementUnits) + ")"}
                  value={measurementDrafts?.height_cm.current.text ?? ""}
                  editable={!!measurementDrafts && !saving}
                  onChangeText={(text) =>
                    setMeasurementDrafts((drafts) => drafts ? editProfileMeasurementDraft(drafts, "height_cm", text) : null)
                  }
                  mode="outlined"
                  keyboardType="numeric"
                  style={styles.metricInput}
                />
              </View>
            </View>

            <Text variant="bodySmall" style={styles.skipHint}>
              You can skip this step and add metrics later from your profile.
            </Text>
          </ScrollView>
        );

      case "complete":
        return (
          <View style={styles.stepContent}>
            <Text style={styles.welcomeEmoji}>✓</Text>
            <Text variant="headlineMedium" style={styles.welcomeTitle}>
              Ready to train
            </Text>
            <Text variant="bodyMedium" style={styles.welcomeText}>
              Create your first program or open an existing cycle.
            </Text>

            <Surface style={styles.tipsCard} elevation={1}>
              <Text variant="titleSmall" style={styles.tipsTitle}>
                Training tips
              </Text>
              <Text variant="bodySmall" style={styles.tipText}>
                • Open Today to train and log results
              </Text>
              <Text variant="bodySmall" style={styles.tipText}>
                • Use Programs to plan your next cycle
              </Text>
              <Text variant="bodySmall" style={styles.tipText}>
                • Change equipment or session length with AI
              </Text>
              <Text variant="bodySmall" style={styles.tipText}>
                • Stuck? noah@halteres.ai
              </Text>
            </Surface>
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
    >
      <View style={styles.container}>
        {/* Progress */}
        <View style={styles.progressContainer}>
          <ProgressBar
            progress={(currentStep + 1) / ONBOARDING_STEPS.length}
            color={palette.blue}
            style={styles.progressBar}
          />
          <View style={styles.stepsRow}>
            {ONBOARDING_STEPS.map((step, index) => (
              <View
                key={step.id}
                style={[
                  styles.stepDot,
                  index <= currentStep && styles.stepDotActive,
                ]}
              />
            ))}
          </View>
        </View>

        {/* Content */}
        <View style={styles.content}>{renderStep()}</View>
        {validationError ? <Text accessibilityLiveRegion="polite" style={{ color: "#B42318", marginBottom: 8 }}>{validationError}</Text> : null}
        {saveError ? <Text accessibilityLiveRegion="polite" style={{ color: "#B42318", marginBottom: 8 }}>Could not complete setup. Please try again.</Text> : null}
                {/* Navigation */}
        <View style={styles.navRow}>
          {currentStep > 0 && currentStep < ONBOARDING_STEPS.length - 1 && (
            <Button mode="text" onPress={handleBack}>
              Back
            </Button>
          )}
          <View style={{ flex: 1 }} />
          {currentStep < ONBOARDING_STEPS.length - 1 ? (
            <Button mode="contained" onPress={handleNext}>
              {currentStep === ONBOARDING_STEPS.length - 2
                ? "Almost Done"
                : "Next"}
            </Button>
          ) : (
            <Button mode="contained" onPress={handleComplete} loading={saving} disabled={saving}>
              Let's Go!
            </Button>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.paper,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
  },
  progressContainer: {
    marginBottom: 20,
  },
  progressBar: {
    height: 4,
    borderRadius: 2,
  },
  stepsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    paddingHorizontal: 20,
  },
  stepDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#e0e0e0",
  },
  stepDotActive: {
    backgroundColor: palette.blue,
  },
  content: {
    flex: 1,
  },
  stepContent: {
    flex: 1,
  },
  welcomeEmoji: {
    fontSize: 64,
    textAlign: "center",
    marginTop: 40,
    marginBottom: 20,
  },
  welcomeTitle: {
    textAlign: "center",
    fontWeight: "bold",
    marginBottom: 12,
  },
  welcomeText: {
    textAlign: "center",
    opacity: 0.7,
    marginBottom: 32,
    paddingHorizontal: 20,
  },
  featuresCard: {
    padding: 20,
    borderRadius: 12,
    backgroundColor: palette.paperSunken,
  },
  featuresTitle: {
    fontWeight: "600",
    marginBottom: 16,
  },
  featureRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 12,
  },
  featureText: {
    flex: 1,
    opacity: 0.8,
  },
  stepTitle: {
    fontWeight: "bold",
    marginBottom: 8,
  },
  stepSubtitle: {
    opacity: 0.7,
    marginBottom: 24,
  },
  input: {
    marginBottom: 8,
  },
  inputHint: {
    opacity: 0.5,
    marginLeft: 4,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 20,
  },
  metricField: {
    width: "47%",
  },
  metricInput: {
    fontSize: 14,
  },
  sectionLabel: {
    fontWeight: "600",
    marginTop: 8,
    marginBottom: 12,
  },
  skipHint: {
    opacity: 0.5,
    textAlign: "center",
    marginTop: 16,
  },
  tipsCard: {
    padding: 20,
    borderRadius: 12,
    backgroundColor: palette.blueWash,
  },
  tipsTitle: {
    fontWeight: "600",
    color: palette.blue,
    marginBottom: 12,
  },
  tipText: {
    marginBottom: 8,
    opacity: 0.8,
    lineHeight: 20,
  },
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingTop: 16,
  },
});
