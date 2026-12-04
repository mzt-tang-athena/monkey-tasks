import * as React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from "react-native";
import { caretAfter } from "@/lib/journal/writing";
import { journal, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";

// The browser's focus ring is suppressed on web so no UA ring appears
// inside the page, as the capture input does it.
const noFocusOutline = Platform.select({
  web: { outlineStyle: "none" } as unknown as TextStyle,
  default: {},
});

// A browser textarea keeps its own height unless it is told to size to
// its content. Native inputs grow by themselves.
const autoSizedInput = Platform.select({
  web: { fieldSizing: "content" } as unknown as TextStyle,
  default: {},
});

/**
 * One writing session's field, on the ruled page. It sits on the block
 * it edits, or on the bottom line, and its rail carries the block's
 * time. A new block's clock ticks in the accent until the first
 * keystroke fixes it.
 *
 * The field is one multiline input, so Return is a new line in the
 * same input: the keyboard never drops between bullets. Return saves
 * the line, and the page saves the rest when the keyboard goes down.
 */
export function BlockEditor({
  text,
  time,
  live,
  caret,
  session,
  label,
  onChangeText,
  onReturn,
  onFocus,
  onBlur,
}: {
  text: string;
  /** The rail's time: the block's own, or the live clock. */
  time: string;
  /** True while a new block's clock still ticks. */
  live: boolean;
  /** Where the caret lands when the session opens, or null for the end. */
  caret: number | null;
  /** Bumped when the session opens, so the field takes focus again. */
  session: number;
  label: string;
  onChangeText: (text: string) => void;
  /** Return: the text just typed, so the save sees it in the same frame. */
  onReturn: (text: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const { styles, colors } = useThemedStyles(makeStyles);
  const input = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  // The caret the app places itself: on a session open, or on a save
  // that replaced the text. Between those the native input owns the
  // caret, so a keystroke never races a selection write.
  const [placed, setPlaced] = React.useState<number | null>(
    () => caret ?? text.length,
  );
  // The caret the native input last reported. A ref, so tracking it
  // never re-renders the field.
  const at = React.useRef(caret ?? text.length);
  const typed = React.useRef(text);
  // A save can replace the field's text, as when a merge shows a line
  // another app wrote. The next keystroke compares against that text,
  // not against what was typed before the save, and the caret stays on
  // the operator's own line.
  React.useEffect(() => {
    if (typed.current === text) {
      return;
    }
    setPlaced(caretAfter(typed.current, text, at.current));
    typed.current = text;
  }, [text]);
  // The caret belongs to the session's open, not to every keystroke, so
  // the effect below acts only when the session changes.
  const opened = React.useRef(-1);

  React.useEffect(() => {
    if (opened.current === session) {
      return;
    }
    opened.current = session;
    at.current = caret ?? text.length;
    setPlaced(at.current);
    input.current?.focus();
  }, [session, caret, text]);

  const change = (next: string) => {
    const before = typed.current;
    typed.current = next;
    onChangeText(next);
    if (next.split("\n").length > before.split("\n").length) {
      onReturn(next);
    }
  };

  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        <Text style={[styles.time, live && styles.live]}>{time}</Text>
      </View>
      <View style={styles.gutter} />
      <View style={styles.line}>
        <TextInput
          ref={input}
          value={text}
          onChangeText={change}
          autoFocus
          multiline
          submitBehavior="newline"
          selection={
            placed == null ? undefined : { start: placed, end: placed }
          }
          onSelectionChange={(event) => {
            at.current = event.nativeEvent.selection.start;
            // The native applied the place, so it owns the caret again.
            setPlaced((current) => (current == null ? current : null));
          }}
          onFocus={onFocus}
          onBlur={onBlur}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel={label}
          textAlignVertical="top"
          style={[styles.input, autoSizedInput, noFocusOutline]}
        />
      </View>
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
    rail: {
      width: journal.rail,
    },
    gutter: {
      width: StyleSheet.hairlineWidth,
    },
    time: {
      ...type.meta,
      lineHeight: journal.line,
      color: colors.inkMuted,
      fontVariant: ["tabular-nums"],
      textAlign: "right",
    },
    live: {
      color: colors.accent,
    },
    line: {
      flex: 1,
    },
    // The field sits on the rules with no padding, so a wrapped line
    // lands on the next rule as the drawn text does.
    input: {
      ...type.body,
      lineHeight: journal.line,
      minHeight: journal.line,
      color: colors.ink,
      padding: 0,
    },
  }),
});
