import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { MotionScrollView } from "@/components/motion/scroll-view";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { useClampedHeight } from "@/hooks/use-clamped-height";
import { useThemedStyles } from "@/theme/theme-provider";
import { spacing, type, type Palette } from "@/theme/tokens";
import type { Clash } from "../lib/clash";

const onItsOwnLines = (text: string) => (text.includes("\n") ? `\n${text}` : text);

export function ClashBanner({
  clash: { lines, rows, canKeepMine },
  cap,
  onKeepMine,
  onTakeTheirs,
}: {
  clash: Clash;
  cap: number;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const { height, onLayout } = useClampedHeight(cap);
  const [isWhole, setIsWhole] = React.useState(false);
  const focus =
    height === cap ? ({ tabIndex: 0, role: "group", "aria-label": "What changed" } as const) : {};
  const hidden = rows.reduce((total, row) => total + row.hidden, 0);
  const more =
    hidden > 0
      ? `Show ${hidden} more ${hidden === 1 ? "difference" : "differences"}`
      : "Show the full text";

  return (
    <Banner tone="danger">
      <MotionScrollView
        style={{ height, maxHeight: cap }}
        nestedScrollEnabled
        persistentScrollbar
        {...focus}
      >
        <View style={styles.question} onLayout={onLayout}>
          <Text style={styles.title}>Not saved.</Text>
          {lines.map((line) => (
            <Text key={line} style={styles.line}>
              {line}
            </Text>
          ))}
          {rows.map(({ title, brief, whole }) => (
            <View key={title} style={styles.row}>
              <Text style={styles.field}>{title}</Text>
              <View style={styles.differences}>
                {(isWhole ? whole : brief).map(({ mine, theirs }, at) => (
                  <View key={at}>
                    <Text style={styles.value}>
                      <Text style={styles.whose}>Mine: </Text>
                      {onItsOwnLines(mine)}
                    </Text>
                    <Text style={styles.value}>
                      <Text style={styles.whose}>Theirs: </Text>
                      {onItsOwnLines(theirs)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
        </View>
      </MotionScrollView>
      {rows.some((row) => row.isCut) ? (
        <View style={styles.show}>
          <Button
            variant="text"
            tone="danger"
            label={isWhole ? "Show less" : more}
            onPress={() => setIsWhole(!isWhole)}
          />
        </View>
      ) : null}
      <View style={styles.actions}>
        {canKeepMine ? (
          <Button
            variant="text"
            tone="danger"
            label="Keep mine"
            accessibilityLabel="keep mine, and save it to the note"
            onPress={onKeepMine}
          />
        ) : null}
        <Button
          variant="text"
          tone="danger"
          label="Use theirs"
          accessibilityLabel="use theirs, discarding mine"
          onPress={onTakeTheirs}
        />
      </View>
    </Banner>
  );
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    question: {
      gap: spacing.xs,
    },
    title: {
      ...type.control,
      fontWeight: "600",
      color: colors.danger,
    },
    line: {
      ...type.meta,
      color: colors.danger,
    },
    row: {
      paddingTop: spacing.xs,
    },
    differences: {
      gap: spacing.s,
    },
    field: {
      ...type.meta,
      fontWeight: "600",
      color: colors.ink,
    },
    value: {
      ...type.meta,
      color: colors.ink,
    },
    whose: {
      fontWeight: "600",
      color: colors.danger,
    },
    show: {
      alignItems: "flex-start",
    },
    actions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.s,
    },
  }),
});
