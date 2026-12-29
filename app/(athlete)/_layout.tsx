import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, Button, Text, View } from "react-native";
import { AthleteTabBar } from "@/components/navigation/AthleteTabBar";
import { useAuth } from "@/hooks/useAuth";
import { palette } from "@/lib/theme";

export default function AthleteLayout() {
  const { user, isLoading, loadingProfile, profile, profileIssue, profileGeneration, refetchProfile } = useAuth();

  if (isLoading || loadingProfile) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: palette.paper,
        }}
      >
        <ActivityIndicator size="large" color={palette.blue} />
      </View>
    );
  }

  if (!user) return <Redirect href="/(auth)/login" />;

  if (!profile) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: palette.paper }}>
        <Text accessibilityRole="alert" style={{ textAlign: "center", marginBottom: 16 }}>
          {profileIssue === "missing" ? "We couldn't find your profile." : "We couldn't load your profile."}
        </Text>
        <Button title="Try again" onPress={() => void refetchProfile()} />
      </View>
    );
  }

  return (
    <Tabs
      key={profileGeneration}
      tabBar={(props) => <AthleteTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarStyle: { position: "absolute" },
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Today" }} />
      <Tabs.Screen name="programs" options={{ title: "Programs" }} />
      <Tabs.Screen name="history" options={{ title: "History" }} />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
      <Tabs.Screen name="feedback" options={{ href: null }} />
      <Tabs.Screen name="workout" options={{ href: null }} />
      <Tabs.Screen name="change-password" options={{ href: null }} />
    </Tabs>
  );
}
