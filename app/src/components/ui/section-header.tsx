import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { spacing, touchTarget, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { FoldChevron } from "./fold-chevron";
import { Pressable } from "./pressable";

export type SectionTone = "accent" | "danger" | "muted" | "faint";

/**
 * The eyebrow label over a group of rows, with an optional count:
 * "TODAY  3". It holds no spacing of its own; the list around it sets
 * the space above and below. Assistive tech reads it as a header.
 *
 * Given `expanded`, it becomes a disclosure: the label, the count and a
 * chevron on one 44pt row. With `onPress` the row is a button that
 * reports its state, and without it the row is still, for a preview.
 */
export function SectionHeader({
  label,
  count,
  tone = "accent",
  expanded,
  onPress,
}: {
  label: string;
  count?: number;
  tone?: SectionTone;
  /** Whether the group shows its rows. Leave it out for a plain label. */
  expanded?: boolean;
  /** Open or close the group. Leave it out for a still disclosure. */
  onPress?: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const text = (
    <Text style={[styles.label, styles[tone]]}>
      {label}
      {count != null ? `  ${count}` : null}
    </Text>
  );

  if (expanded === undefined) {
    return (
      <Text accessibilityRole="header" style={[styles.label, styles[tone]]}>
        {label}
        {count != null ? `  ${count}` : null}
      </Text>
    );
  }

  const row = (
    <>
      {text}
      <FoldChevron open={expanded} />
    </>
  );
  if (onPress == null) {
    return <View style={styles.disclosure}>{row}</View>;
  }
  return (
    <Pressable
      style={({ pressed }) => [
        styles.disclosure,
        pressed && styles.disclosurePressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        count == null
          ? label
          : `${label} ${count} ${count === 1 ? "task" : "tasks"}`
      }
      aria-expanded={expanded}
    >
      {row}
    </Pressable>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    label: {
      ...type.eyebrow,
    },
    accent: {
      color: colors.accent,
    },
    danger: {
      color: colors.danger,
    },
    muted: {
      color: colors.inkMuted,
    },
    // Done work recedes by its ink step alone. The faint step sits
    // near 2 to 1, too low for a group the user opens on purpose, so
    // this reads the muted step, which clears 4.5 to 1 in every
    // palette. The strikethrough and filled check carry "done".
    faint: {
      color: colors.inkMuted,
    },
    // The whole row is the target, so a finger near the label still
    // opens the group.
    disclosure: {
      alignSelf: "stretch",
      minHeight: touchTarget,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
    },
    disclosurePressed: {
      opacity: 0.7,
    },
  }),
});
