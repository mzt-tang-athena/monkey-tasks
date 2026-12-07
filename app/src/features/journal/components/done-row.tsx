import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/components/ui/pressable";
import { Icon } from "@/components/ui/icon";
import type { DoneTask } from "@/lib/journal/done";
import { journal, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";

/**
 * One task ticked today, on the ruled page. It reads as a log line: the
 * tick's time in the rail, a check and the name in muted ink. A tap
 * opens the task editor, so the page never edits a task in place
 * (ADR 20261127-journal-tap-to-write).
 *
 * The row is not a block, so it owns no target in the note. Its time
 * sits on the same rule as a block's, and its name starts after the
 * check, which sets the log apart from the writing.
 */
export function DoneRow({
  row,
  onPress,
  reach = { above: true, below: true },
}: {
  row: DoneTask;
  /** Opens the task editor for this row. */
  onPress: () => void;
  /**
   * The edges that may reach past the row. A row beside another on the
   * next rule keeps that edge flush, so no two touch areas overlap.
   */
  reach?: { above: boolean; below: boolean };
}) {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      // The visible text reads time, then name, so the name says the
      // same in that order. A reader hears the row as one control.
      accessibilityLabel={
        row.time == null ? `${row.name}, done today` : `${row.time} ${row.name}, done`
      }
      style={styles.row}
      // The row is one ruled line. Its touch area reaches 44 into a
      // blank rule, and stops at the edge it shares with the next row.
      hitSlop={{
        top: reach.above ? spacing.s : 0,
        bottom: reach.below ? spacing.s : 0,
      }}
      testID={`journal-done:${row.name}`}
    >
      <View style={styles.rail}>
        {row.time == null ? null : <Text style={styles.time}>{row.time}</Text>}
      </View>
      <View style={styles.gutter} />
      <View style={styles.line}>
        <View style={styles.mark}>
          <Icon name="check" color="inkMuted" size={16} />
        </View>
        {/* A non-breaking space joins the rail's time to the name for
            the row's accessible name: the flex gap draws the space on
            screen but leaves no text for the name (see task-row-face). */}
        <Text style={styles.name}>{`\u00a0${row.name}`}</Text>
      </View>
    </Pressable>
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
    // The check holds the first line's height, so a name that wraps
    // leaves it on the top line and keeps the rules aligned.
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
    name: {
      ...type.body,
      lineHeight: journal.line,
      color: colors.inkMuted,
      flexShrink: 1,
    },
  }),
});
