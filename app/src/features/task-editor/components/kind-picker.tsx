import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Pressable } from "@/components/ui/pressable";
import { radius, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { WorkKindLink } from "@/types/task";
import { kindWords } from "../model";

/** The kinds the editor can write, in the picker's order. */
export const KIND_CHOICES: readonly WorkKindLink[] = [
  "[[tasks]]",
  "[[deeds]]",
  "[[quests]]",
  "[[series]]",
];

/** One line of help under each kind's name. */
const HINTS: Record<WorkKindLink, string> = {
  "[[tasks]]": "A commitment you owe.",
  "[[deeds]]": "A project with a status.",
  "[[quests]]": "An optional plan with a date.",
  "[[series]]": "Something you always want to do. No date.",
};

/**
 * The Kind picker: Task, Deed, Quest and Evergreen. A switch drops the fields the
 * new kind cannot hold and writes what it needs; the sheet owns that
 * write, so a quest with no date can open the Due picker first.
 */
export function KindPicker({
  current,
  onPick,
}: {
  current: WorkKindLink | null;
  onPick: (kind: WorkKindLink) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.body}>
      <View style={styles.rows}>
        {KIND_CHOICES.map((kind) => {
          const chosen = current === kind;
          return (
            <Pressable
              key={kind}
              testID={`kind-picker:${kindWords(kind).toLowerCase()}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => onPick(kind)}
              accessibilityRole="button"
              accessibilityLabel={kindWords(kind)}
              aria-pressed={chosen}
            >
              <View style={styles.rowText}>
                <Text style={[styles.name, chosen && styles.nameChosen]}>
                  {kindWords(kind)}
                </Text>
                <Text aria-hidden style={styles.hint}>
                  {HINTS[kind]}
                </Text>
              </View>
              {chosen ? <Icon name="check" color="accent" /> : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.footnote}>
        A quest needs a date. A deed carries a status. An evergreen has no
        date or repeat.
      </Text>
    </View>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    body: {
      gap: spacing.m,
    },
    rows: {
      borderRadius: radius,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      overflow: "hidden",
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.m,
      minHeight: 48,
      paddingHorizontal: spacing.m,
      paddingVertical: spacing.s,
      backgroundColor: colors.surface,
    },
    pressed: {
      backgroundColor: colors.pressed,
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    name: {
      ...type.body,
      color: colors.ink,
    },
    nameChosen: {
      fontWeight: "600",
      color: colors.accent,
    },
    hint: {
      ...type.meta,
      color: colors.inkMuted,
    },
    footnote: {
      ...type.meta,
      color: colors.inkMuted,
    },
  }),
});
