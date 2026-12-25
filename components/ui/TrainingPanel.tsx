import { Pressable, StyleSheet, View, type ViewProps } from "react-native";
import Svg, { Ellipse, G } from "react-native-svg";
import { palette } from "@/lib/theme";
import { AppText } from "./AppText";

export function TrainingPanel({
  caption,
  title,
  summary,
  children,
}: ViewProps & { caption: string; title: string; summary?: string | null }) {
  return (
    <View style={styles.panel}>
      <View pointerEvents="none" style={styles.art}>
        <Svg width={190} height={180} viewBox="0 0 190 180">
          <G rotation={32} origin="95,90">
            {Array.from({ length: 10 }, (_, index) => (
              <Ellipse
                key={index}
                cx={68 + index * 10}
                cy={88}
                rx={34}
                ry={78}
                fill="none"
                stroke={index === 9 ? "#8BF2DC" : "#BAB2FF"}
                strokeWidth={index === 9 ? 6 : 2.5}
                opacity={0.24 + index * 0.08}
              />
            ))}
          </G>
        </Svg>
      </View>
      <AppText variant="label" color="#A0F8E0" style={styles.caption}>
        {caption}
      </AppText>
      <AppText variant="display" color="white" style={styles.title}>
        {title}
      </AppText>
      {summary ? (
        <AppText color="#F0EFFF" numberOfLines={3}>
          {summary}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

export function PanelButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.8 : 1 }]}
    >
      <AppText variant="title" color={palette.blueDeep}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: "#3927B0",
    padding: 22,
    gap: 14,
    borderRadius: 24,
    overflow: "hidden",
  },
  art: { position: "absolute", right: -52, top: -47 },
  caption: { paddingRight: 85 },
  title: { fontSize: 30, lineHeight: 36, letterSpacing: -1, paddingRight: 46 },
  button: {
    backgroundColor: "white",
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    marginTop: 6,
  },
});
