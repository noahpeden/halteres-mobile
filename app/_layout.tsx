import { UnitSystemProvider } from "@/components/providers/UnitSystemProvider";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { PaperProvider } from "react-native-paper";
import AIConsentModal from "@/components/ai/AIConsentModal";
import { AuthProvider } from "@/components/providers/AuthProvider";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { fontAssets, palette, paperTheme } from "@/lib/theme";

export { brandColors } from "@/lib/theme";

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [fontsLoaded] = useFonts(fontAssets);

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: palette.paper }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.paper }}>
      <PaperProvider theme={paperTheme}>
        <QueryProvider>
          <UnitSystemProvider>
          <AuthProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: palette.paper },
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(athlete)" />
            </Stack>
            <AIConsentModal />
            <StatusBar style="dark" />
          </AuthProvider>
        </UnitSystemProvider>
        </QueryProvider>
      </PaperProvider>
    </GestureHandlerRootView>
  );
}
