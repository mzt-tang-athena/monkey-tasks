import * as React from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { measure, radiusFloating, shadows, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { BannerAction } from "./banner";
import { Button } from "./button";
import { Overlay } from "./overlay-host";

/**
 * A banner that floats above the page at `layers.toast`, such as a
 * failed capture. It holds a message and up to two actions: the first
 * reads as the main one, the second as a quiet dismiss. The caller
 * places it with `bottom`, the distance from the window's bottom edge.
 * A `danger` toast reports a failure. An `info` toast reports a done
 * action, such as a delete with its Undo.
 */
export function Toast({
  message,
  quotes = [],
  actions = [],
  bottom,
  tone = "danger",
}: {
  message: string;
  quotes?: string[];
  actions?: [BannerAction] | [BannerAction, BannerAction] | [];
  bottom: number;
  tone?: "danger" | "info";
}) {
  const { styles } = useThemedStyles(makeStyles);
  const textStyle = [styles.message, tone === "info" && styles.info];
  return (
    <Overlay layer="toast">
      <View pointerEvents="box-none" style={[styles.dock, { bottom }]}>
        <View role="alert" aria-live="polite" style={styles.toast}>
          <View style={styles.words}>
            {quotes.length === 0 ? (
              <Text style={textStyle} numberOfLines={3}>
                {message}
              </Text>
            ) : (
              <CutAtQuotes message={message} quotes={quotes} style={textStyle} />
            )}
          </View>
          {actions.map((action, index) => (
            <Button
              key={action.label}
              variant="text"
              tone={index === 0 ? "accent" : "muted"}
              label={action.label}
              accessibilityLabel={action.accessibilityLabel}
              onPress={action.onPress}
            />
          ))}
        </View>
      </View>
    </Overlay>
  );
}

function rowsOf(message: string, quotes: string[]): { text: string; isQuote: boolean }[] {
  const rows: { text: string; isQuote: boolean }[] = [];
  let rest = message;
  for (const quote of quotes) {
    const at = rest.indexOf(quote);
    rows.push({ text: rest.slice(0, at).trim(), isQuote: false }, { text: quote, isQuote: true });
    rest = rest.slice(at + quote.length);
  }
  return [...rows, { text: rest.trim(), isQuote: false }].filter(({ text }) => text !== "");
}

function CutAtQuotes({
  message,
  quotes,
  style,
}: {
  message: string;
  quotes: string[];
  style: StyleProp<TextStyle>;
}) {
  return rowsOf(message, quotes).map(({ text, isQuote }, index) => (
    <Text key={index} style={style} numberOfLines={isQuote ? 1 : undefined}>
      {text}
    </Text>
  ));
}

const makeStyles = (colors: Palette) => ({
  styles: StyleSheet.create({
    // The dock spans the window and centers the toast, which holds to
    // the reading measure (ADR 0010).
    dock: {
      position: "absolute",
      left: 0,
      right: 0,
      paddingHorizontal: spacing.m,
      alignItems: "center",
    },
    toast: {
      width: "100%",
      maxWidth: measure,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.s,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      borderRadius: radiusFloating,
      paddingHorizontal: spacing.m,
      paddingVertical: spacing.s,
      ...shadows.floating,
    },
    words: {
      flex: 1,
    },
    message: {
      ...type.meta,
      color: colors.danger,
    },
    info: {
      color: colors.ink,
    },
  }),
});
