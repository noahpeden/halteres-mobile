import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { LoginForm } from "@/components/forms/LoginForm";
import { SignupForm } from "@/components/forms/SignupForm";
import { AppText } from "@/components/ui/AppText";
import { TrainingPanel } from "@/components/ui/TrainingPanel";
import { Screen } from "@/components/ui/Screen";
import { fonts, palette, SUPPORT_EMAIL } from "@/lib/theme";

export default function LoginScreen() {
  const [activeTab, setActiveTab] = useState<"login" | "signup">("login");

  return (
    <Screen notebook={false} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <TrainingPanel
              caption="Halteres"
              title={
                activeTab === "login" ? "Ready to train?" : "Plan your training"
              }
              summary={
                activeTab === "login"
                  ? "Sign in to open your next session."
                  : "Build a cycle that fits your goals and adapt each session as you go."
              }
            />
          </View>
          <View style={styles.switcher}>
            {(
              [
                ["login", "Sign in"],
                ["signup", "Join"],
              ] as const
            ).map(([key, label]) => {
              const on = activeTab === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setActiveTab(key)}
                  style={[styles.switchItem, on && styles.switchOn]}
                >
                  <AppText
                    variant="label"
                    style={{ color: on ? palette.paper : palette.inkSoft }}
                  >
                    {label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.form}>
            {activeTab === "login" ? <LoginForm /> : <SignupForm />}
          </View>

          <AppText variant="bodySmall" style={styles.contact}>
            Questions? {SUPPORT_EMAIL}
          </AppText>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 40,
  },
  hero: {
    marginBottom: 28,
  },
  switcher: {
    flexDirection: "row",
    backgroundColor: palette.paperSunken,
    borderRadius: 999,
    padding: 4,
    marginBottom: 22,
  },
  switchItem: {
    flex: 1,
    alignItems: "center",
    minHeight: 44,
    justifyContent: "center",
    paddingVertical: 9,
    borderRadius: 999,
  },
  switchOn: {
    backgroundColor: palette.ink,
  },
  form: {
    backgroundColor: palette.paperElevated,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: "rgba(26, 35, 50, 0.05)",
  },
  contact: {
    textAlign: "center",
    marginTop: 24,
    fontFamily: fonts.ui,
  },
});
