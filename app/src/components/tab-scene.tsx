import type { PropsWithChildren } from "react";
import { Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { useIsFocused } from "expo-router";

const unseen = Platform.select({
  web: { visibility: "hidden" } as unknown as ViewStyle,
  default: {},
});

export function TabScene({ children }: PropsWithChildren) {
  const focused = useIsFocused();
  return <View style={[styles.scene, !focused && unseen]}>{children}</View>;
}

const styles = StyleSheet.create({
  scene: { flex: 1 },
});
