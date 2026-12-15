import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Landing } from "@/components/motion/landing";
import type { TaskItem } from "@/types/task";
import { isOptional } from "@/lib/work-rules";
import { pillDateLabel } from "@/features/planner/lib/labels";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { fonts, radii, spacing, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { rowKey } from "@/stores/tasks/rows";

/** Round-1 tray pills, back as draggable chips: drag-first, no tick. */
export function TaskPills({
  tasks,
  copy = false,
}: {
  tasks: TaskItem[];
  copy?: boolean;
}) {
  const { styles } = useThemedStyles(makeStyles);
  if (tasks.length === 0) {
    return null;
  }
  return (
    <View style={styles.wrap}>
      {tasks.map((task) => {
        const optional = isOptional(task);
        const face = (
          <>
            <View style={styles.grip}>
              <View style={styles.gripDot} />
              <View style={styles.gripDot} />
            </View>
            {/* A placed pill carries its date; dragging moves it. */}
            {task.data?.due != null ? (
              <Text style={styles.date}>{pillDateLabel(task)}</Text>
            ) : null}
            <Text
              style={[styles.text, optional && styles.textOptional]}
              numberOfLines={1}
            >
              {task.name}
            </Text>
          </>
        );
        const chip = (testID?: string) => (
          <View
            testID={testID}
            style={[styles.chip, optional && styles.chipOptional]}
          >
            {face}
          </View>
        );
        return copy ? (
          <React.Fragment key={rowKey(task.id)}>{chip()}</React.Fragment>
        ) : (
          <PlanDrag.Source
            key={rowKey(task.id)}
            payload={task}
            hold="pill"
            testID={`pill:${task.name}`}
          >
            <Landing id={task.id}>{chip(`pill-chip:${task.name}`)}</Landing>
          </PlanDrag.Source>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    wrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.s,
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      borderRadius: radii.pill,
      paddingLeft: spacing.m,
      paddingRight: spacing.m,
      paddingVertical: spacing.s,
      maxWidth: "100%",
    },
    // A quest pill draws an outline, never a fill (glyph ADR, amendment
    // 2026-11-30).
    chipOptional: {
      backgroundColor: "transparent",
      borderColor: colors.inkMuted,
      borderStyle: "dashed",
    },
    grip: {
      alignItems: "center",
      gap: 2,
    },
    gripDot: {
      width: 10,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.inkFaint,
    },
    text: {
      fontSize: 13,
      lineHeight: 18,
      fontFamily: fonts.body,
      color: colors.ink,
    },
    textOptional: {
      color: colors.inkMuted,
    },
    date: {
      fontSize: 11,
      lineHeight: 15,
      fontFamily: fonts.body,
      color: colors.inkMuted,
      fontWeight: "600",
      fontVariant: ["tabular-nums"],
    },
  }),
});
