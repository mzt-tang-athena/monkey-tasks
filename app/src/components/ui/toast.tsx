import * as React from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { measure, radiusFloating, shadows, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { BannerAction } from "./banner";
import { Button } from "./button";
import { Overlay } from "./overlay-host";

export const ToastFloor = React.createContext(0);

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
  quote,
  details = [],
  actions = [],
  takesPresses = true,
  bottom,
  tone = "danger",
  onHeight,
}: {
  message: string;
  quote?: string;
  details?: string[];
  actions?: [BannerAction] | [BannerAction, BannerAction] | [];
  takesPresses?: boolean;
  bottom: number;
  tone?: "danger" | "info";
  onHeight?: (height: number) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const floor = React.useContext(ToastFloor);
  const textStyle = [styles.message, tone === "info" && styles.info];
  return (
    <Overlay layer="toast">
      <View
        pointerEvents="box-none"
        style={[styles.dock, { bottom: Math.max(bottom, floor) }]}
        onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}
      >
        <View role="alert" aria-live="polite" style={styles.toast}>
          <View style={styles.words}>
            {quote == null ? (
              <Text style={textStyle} numberOfLines={3}>
                {message}
              </Text>
            ) : (
              <CutAtQuote message={message} quote={quote} style={textStyle} />
            )}
            {details.map((detail) => (
              <Text key={detail} style={[styles.message, styles.info]} numberOfLines={2}>
                {detail}
              </Text>
            ))}
          </View>
          {actions.map((action, index) => (
            <Button
              key={action.label}
              variant="text"
              tone={index === 0 ? "accent" : "muted"}
              label={action.label}
              disabled={!takesPresses}
              accessibilityLabel={action.accessibilityLabel}
              onPress={action.onPress}
            />
          ))}
        </View>
      </View>
    </Overlay>
  );
}

function CutAtQuote({
  message,
  quote,
  style,
}: {
  message: string;
  quote: string;
  style: StyleProp<TextStyle>;
}) {
  const at = message.indexOf(quote);
  const lead = message.slice(0, at).trimEnd();
  const rest = message.slice(at + quote.length).trimStart();
  return (
    <>
      {lead === "" ? null : <Text style={style}>{lead}</Text>}
      <Text style={style} numberOfLines={1}>
        {quote}
      </Text>
      {rest === "" ? null : <Text style={style}>{rest}</Text>}
    </>
  );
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
      flexWrap: "wrap",
      justifyContent: "flex-end",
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
      minWidth: 96,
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
