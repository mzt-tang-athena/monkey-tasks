import * as React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { FoldChevron } from "@/components/ui/fold-chevron";
import { Icon } from "@/components/ui/icon";
import { Pressable } from "@/components/ui/pressable";
import { journal, spacing, touchTarget, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { FoldWords } from "@/features/journal/lib/labels";

const headingRoles =
  Platform.OS === "web"
    ? ({ line: "header", button: "button" } as const)
    : ({ line: undefined, button: "header" } as const);

export function FoldLine({
  words,
  open,
  onPress,
}: {
  words: FoldWords;
  open: boolean;
  onPress: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const roles =
    words.time == null ? headingRoles : ({ line: undefined, button: "button" } as const);
  return (
    <View
      accessibilityRole={roles.line}
      testID={`journal-fold:${words.time ?? "today"}`}
    >
      <View
        aria-hidden
        importantForAccessibility="no-hide-descendants"
        style={styles.row}
      >
        <View style={styles.rail}>
          {words.time == null ? null : <Text style={styles.time}>{words.time}</Text>}
        </View>
        <View style={styles.gutter} />
        <View style={styles.line}>
          {words.time == null ? null : (
            <View style={styles.mark}>
              <Icon name="check" color="inkMuted" size={16} />
            </View>
          )}
          {words.time == null ? (
            <Text style={styles.heading}>{words.text}</Text>
          ) : (
            <Text style={styles.text}>{`\u00a0${words.text}`}</Text>
          )}
          <View style={styles.mark}>
            <FoldChevron open={open} size={16} />
          </View>
        </View>
      </View>
      <Pressable
        onPress={onPress}
        accessibilityRole={roles.button}
        accessibilityLabel={words.name}
        aria-expanded={open}
        style={styles.target}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.s,
      minHeight: journal.line,
    },
    target: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: journal.line - touchTarget,
    },
    rail: {
      width: journal.rail,
    },
    gutter: {
      width: StyleSheet.hairlineWidth,
    },
    line: {
      flex: 1,
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.s,
    },
    mark: {
      height: journal.line,
      justifyContent: "center",
    },
    time: {
      ...type.meta,
      lineHeight: journal.line,
      color: colors.inkMuted,
      fontVariant: ["tabular-nums"],
      textAlign: "right",
    },
    text: {
      ...type.body,
      lineHeight: journal.line,
      color: colors.inkMuted,
      flexShrink: 1,
    },
    heading: {
      ...type.eyebrow,
      lineHeight: journal.line,
      color: colors.inkMuted,
      flexShrink: 1,
    },
  }),
});
