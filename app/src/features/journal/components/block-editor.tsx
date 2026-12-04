import * as React from "react";
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from "react-native";
import { Pressable } from "@/components/ui/pressable";
import { insertMention, mentionAt } from "@/lib/journal/mention";
import { caretAfter } from "@/lib/journal/writing";
import { searchReferences } from "@/lib/references/search";
import { journal, radius, spacing, type, type Palette } from "@/theme/tokens";
import { useThemedStyles } from "@/theme/theme-provider";
import type { ReferenceNote } from "@/types/reference";

/** The list shows five notes at most, as the ADR says. */
const SUGGESTIONS = 5;
/** A press on the list blurs the field just before the pick lands. */
const PICK_BLUR_MS = 750;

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
  references = null,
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
  /** The References folder's notes, or null while the first read runs. */
  references?: ReferenceNote[] | null;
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
  // The caret the native input last reported, as a ref for the saves
  // that need it and in state for the `@` list, which opens and filters
  // on where the caret sits.
  const at = React.useRef(caret ?? text.length);
  const [caretNow, setCaretNow] = React.useState(caret ?? text.length);
  const typed = React.useRef(text);
  // A save can replace the field's text, as when a merge shows a line
  // another app wrote. The next keystroke compares against that text,
  // not against what was typed before the save, and the caret stays on
  // the operator's own line.
  React.useEffect(() => {
    if (typed.current === text) {
      return;
    }
    const next = caretAfter(typed.current, text, at.current);
    setPlaced(next);
    at.current = next;
    setCaretNow(next);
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
    setCaretNow(at.current);
    setPlaced(at.current);
    input.current?.focus();
  }, [session, caret, text]);

  // A press on the list must not take focus from the field, or the
  // session ends before the pick lands. On the web the list swallows
  // the press's default focus move; on a phone the field takes focus
  // back after the pick.
  const pressedAt = React.useRef(0);
  const list = React.useRef<React.ComponentRef<typeof View>>(null);
  const mention = mentionAt(text, caretNow);
  const open = mention != null;
  React.useEffect(() => {
    if (Platform.OS !== "web" || !open) {
      return;
    }
    const node = list.current as unknown as HTMLElement | null;
    if (node == null) {
      return;
    }
    const stop = (event: MouseEvent) => event.preventDefault();
    node.addEventListener("mousedown", stop);
    return () => node.removeEventListener("mousedown", stop);
  }, [open]);

  const rows =
    mention == null || references == null
      ? []
      : searchReferences(references, mention.query).slice(0, SUGGESTIONS);

  const change = (next: string) => {
    const before = typed.current;
    typed.current = next;
    onChangeText(next);
    if (next.split("\n").length > before.split("\n").length) {
      onReturn(next);
    }
  };

  const pick = (name: string) => {
    if (mention == null) {
      return;
    }
    const next = insertMention(text, mention, name);
    typed.current = next.text;
    at.current = next.caret;
    setCaretNow(next.caret);
    setPlaced(next.caret);
    onChangeText(next.text);
    input.current?.focus();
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
            setCaretNow(at.current);
            // The native applied the place, so it owns the caret again.
            setPlaced((current) => (current == null ? current : null));
          }}
          onFocus={onFocus}
          onBlur={() => {
            // A press on the list blurs the field a moment before the
            // pick lands. The pick focuses it again, so this blur is not
            // the operator leaving the page.
            if (Date.now() - pressedAt.current < PICK_BLUR_MS) {
              return;
            }
            onBlur?.();
          }}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel={label}
          textAlignVertical="top"
          style={[styles.input, autoSizedInput, noFocusOutline]}
        />
        {mention != null && rows.length > 0 ? (
          <View ref={list} style={styles.suggestions}>
            {rows.map((note) => (
              <Pressable
                key={note.name}
                testID={`journal-reference:${note.name}`}
                style={({ pressed }) => [
                  styles.suggestion,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`insert reference ${note.name}`}
                onPressIn={() => {
                  pressedAt.current = Date.now();
                }}
                onPress={() => pick(note.name)}
              >
                <Text style={styles.suggestionName}>{note.name}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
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
      gap: spacing.xs,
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
    // The list sits under the line being typed, in the text column, so
    // the keyboard has room for it above itself.
    suggestions: {
      borderRadius: radius,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairline,
      backgroundColor: colors.surface,
      overflow: "hidden",
    },
    suggestion: {
      minHeight: 44,
      justifyContent: "center",
      paddingHorizontal: spacing.m,
      paddingVertical: spacing.xs,
    },
    pressed: {
      backgroundColor: colors.pressed,
    },
    suggestionName: {
      ...type.body,
      color: colors.ink,
    },
  }),
});
