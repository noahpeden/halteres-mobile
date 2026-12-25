import { Linking, Modal, ScrollView, StyleSheet, View } from "react-native";
import { Button, Surface, Text } from "react-native-paper";
import { AI_PROVIDER_NAMES, useAIConsentStore } from "@/lib/ai/aiConsent";
import { palette } from "@/lib/theme";

const PRIVACY_POLICY_URL = "https://halteres.ai/privacy-policy";

const SHARED_DATA = [
  "Your goals, training history notes and the equipment you list",
  "Body metrics you enter, such as weight, height, maxes and injury notes",
  "Your programs and the workouts and results you log",
  "Ratings and notes you leave on workouts, and what you search for",
];

/**
 * Shown the first time the app is about to send training data to an AI
 * provider (App Store guideline 5.1.2(i)). Mounted once in the root layout.
 */
export default function AIConsentModal() {
  const visible = useAIConsentStore((s) => s.promptVisible);
  const respond = useAIConsentStore((s) => s.respond);
  const promptId = useAIConsentStore((s) => s.promptId);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={() => respond(false, promptId)}
    >
      <View style={styles.backdrop}>
        <Surface style={styles.sheet} elevation={2}>
          <ScrollView contentContainerStyle={styles.content}>
            <Text variant="titleLarge" style={styles.title}>
              Let AI write your training?
            </Text>
            <Text variant="bodyMedium" style={styles.body}>
              Halteres uses third-party AI services ({AI_PROVIDER_NAMES}) to
              write your programs, detail each week, give feedback on workouts,
              sum up your weekly trends and match similar workouts. To do that,
              our server sends them:
            </Text>
            {SHARED_DATA.map((item) => (
              <Text key={item} variant="bodyMedium" style={styles.bullet}>
                {"•"} {item}
              </Text>
            ))}
            <Text variant="bodyMedium" style={styles.body}>
              Your choice applies to this session. You can turn sharing off
              anytime in Profile.
            </Text>
            <Text
              variant="bodyMedium"
              style={styles.link}
              onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}
              accessibilityRole="link"
            >
              Read the privacy policy
            </Text>
          </ScrollView>
          <View style={styles.actions}>
            <Button mode="text" onPress={() => respond(false, promptId)}>
              Not now
            </Button>
            <Button mode="contained" onPress={() => respond(true, promptId)}>
              I agree
            </Button>
          </View>
        </Surface>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  sheet: {
    backgroundColor: palette.paper,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: "85%",
    paddingBottom: 24,
  },
  content: {
    padding: 24,
    gap: 12,
  },
  title: {
    color: palette.ink,
  },
  body: {
    color: palette.ink,
  },
  bullet: {
    color: palette.ink,
    paddingLeft: 8,
  },
  link: {
    color: palette.blue,
    textDecorationLine: "underline",
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingHorizontal: 16,
  },
});
