import * as React from "react";
import { StyleSheet, Text, View } from "react-native";
import { MotionScrollView } from "@/components/motion/scroll-view";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import type { useClampedHeight } from "@/hooks/use-clamped-height";
import { useThemedStyles } from "@/theme/theme-provider";
import { spacing, type, type Palette } from "@/theme/tokens";
import type { Clash } from "../lib/clash";

const onItsOwnLines = (text: string) => (text.includes("\n") ? `\n${text}` : text);

export function ClashBanner({
  clash: { lines, rows, canKeepMine },
  size,
  cap,
  onKeepMine,
  onTakeTheirs,
}: {
  clash: Clash;
  size: ReturnType<typeof useClampedHeight>;
  cap: number;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const [isWhole, setIsWhole] = React.useState(false);
  const focus =
    size.height === cap ? ({ tabIndex: 0, role: "group", "aria-label": "What changed" } as const) : {};
  const hidden = rows.reduce((total, row) => total + row.hidden, 0);
  const more =
    hidden > 0
      ? `Show ${hidden} more ${hidden === 1 ? "difference" : "differences"}`
      : "Show the full text";

  return (
    <Banner tone="danger">
      <MotionScrollView style={{ height: size.height, maxHeight: cap }} nestedScrollEnabled {...focus}>
        <View style={styles.question} onLayout={size.onLayout}>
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
      <View style={styles.actions}>
        {rows.some((row) => row.isCut) ? (
          <Button
            variant="text"
            tone="danger"
            label={isWhole ? "Show less" : more}
            onPress={() => setIsWhole(!isWhole)}
          />
        ) : null}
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
    actions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.s,
    },
  }),
});
