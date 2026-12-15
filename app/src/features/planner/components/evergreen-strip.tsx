import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Pressable } from "@/components/ui/pressable";
import { SectionHeader } from "@/components/ui/section-header";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import {
  fonts,
  radii,
  spacing,
  touchTarget,
  type Palette,
} from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import { usePlannerList } from "./planner-list-context";

/**
 * The evergreens under the list's head row, as dashed chips. A tap
 * opens one in the task editor. A long press lifts it, and a drop on a
 * day writes a task on that day while the chip stays. The last chip adds
 * a new evergreen. `copy` draws the same strip still, for the swipe
 * preview, with no drag source and no press.
 */
export function EvergreenStrip({ copy = false }: { copy?: boolean }) {
  const { styles } = useThemedStyles(makeStyles);
  const { evergreens, open, addEvergreen } = usePlannerList();
  if (evergreens == null) {
    return null;
  }
  // Two notes may show one name, so the controls key on the id then.
  const named = new Map<string, number>();
  for (const task of evergreens) {
    named.set(task.name, (named.get(task.name) ?? 0) + 1);
  }
  return (
    <View testID="evergreen-strip" style={styles.strip}>
      <SectionHeader label="Evergreen" tone="muted" />
      <View style={styles.wrap}>
        {evergreens.map((task) => {
          const duplicate = (named.get(task.name) ?? 0) > 1;
          const file = duplicate ? task.id : task.name;
          const label = `open evergreen ${task.name}${
            duplicate ? ` ${task.id}` : ""
          }`;
          const face = (
            <>
              <Icon name="plant" color="inkMuted" />
              <Text style={styles.text} numberOfLines={1}>
                {task.name}
              </Text>
            </>
          );
          if (copy) {
            return (
              <View key={task.id} style={styles.chip}>
                {face}
              </View>
            );
          }
          return (
            <PlanDrag.Source
              key={task.id}
              payload={task}
              hold="row"
              style={styles.source}
              testID={`evergreen-source:${file}`}
            >
              <Pressable
                style={({ pressed }) => [
                  styles.chip,
                  pressed && styles.pressed,
                ]}
                onPress={() => open(task)}
                accessibilityRole="button"
                accessibilityLabel={label}
                testID={`evergreen:${file}`}
              >
                {face}
              </Pressable>
            </PlanDrag.Source>
          );
        })}
        {copy ? (
          <View style={[styles.chip, styles.add]}>
            <Icon name="plus" size={16} color="inkMuted" />
            <Text style={styles.text}>New</Text>
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [
              styles.chip,
              styles.add,
              pressed && styles.pressed,
            ]}
            onPress={addEvergreen}
            accessibilityRole="button"
            // The visible word is New, so the name carries it (WCAG 2.5.3).
            accessibilityLabel="new evergreen"
          >
            <Icon name="plus" size={16} color="inkMuted" />
            <Text style={styles.text}>New</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    strip: {
      gap: spacing.xs,
    },
    wrap: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.s,
    },
    // The lift tint fills the source's box, so the box takes the chip's
    // round edge.
    source: {
      maxWidth: "100%",
      borderRadius: radii.pill,
      overflow: "hidden",
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      minHeight: touchTarget,
      maxWidth: "100%",
      paddingHorizontal: spacing.m,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderStyle: "dashed",
      borderColor: colors.inkMuted,
      backgroundColor: "transparent",
    },
    add: {
      borderColor: colors.hairline,
    },
    pressed: {
      backgroundColor: colors.pressed,
    },
    text: {
      flexShrink: 1,
      fontSize: 13,
      lineHeight: 18,
      fontFamily: fonts.body,
      color: colors.ink,
    },
  }),
});
