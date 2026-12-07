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
import {
  applyEdit,
  caretAfter,
  editBetween,
  editSize,
} from "@/lib/journal/writing";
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
  // The caret the app places itself: on a session open, on a pick, or on
  // a save that replaced the text. It rides one commit and is then gone,
  // so no later render repeats it. A keystroke's render carries no
  // selection, and the native input keeps the caret it already has.
  const [placed, setPlaced] = React.useState<number | null>(
    () => caret ?? text.length,
  );
  React.useLayoutEffect(() => {
    if (placed == null) {
      return;
    }
    // The place is a one-shot: the commit that carries it clears it, so
    // a later render never repeats the caret. That costs one render per
    // caret move, and it is the point of the state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlaced(null);
  }, [placed]);
  // The caret the native input last reported, as a ref for the saves
  // that need it and in state for the `@` list, which opens and filters
  // on where the caret sits.
  const at = React.useRef(caret ?? text.length);
  const [caretNow, setCaretNow] = React.useState(caret ?? text.length);
  // The text the app means to show. A key's change can land before the
  // page renders the previous one, so this ref carries the newest text.
  const typed = React.useRef(text);
  // The text the native field last reported, and the caret the app means
  // to put it at. A tap on another block or a pick writes both, and the
  // native field can report its next key against the older pair.
  const native = React.useRef(text);
  const intended = React.useRef(caret ?? text.length);
  // A caret the app placed that the native field has not confirmed yet.
  // Until it does, the app's caret is the one it meant, not the older
  // one a key may still be moving.
  const pending = React.useRef<number | null>(null);
  // The texts this field sent up that the page has not echoed yet. A
  // keystroke's echo can land after the next key's change, so the newest
  // sent text alone would read that older echo as another app's write.
  const sent = React.useRef<string[]>([]);
  // The text the page last showed the field.
  const seen = React.useRef(text);
  // A save can replace the field's text, as when a merge shows a line
  // another app wrote. The caret then follows the operator's own line.
  // A keystroke's own echo is not a replacement: the native input
  // already holds the caret for it, and moving it would reorder the
  // keys typed after it.
  React.useLayoutEffect(() => {
    if (text === seen.current) {
      return;
    }
    const before = seen.current;
    seen.current = text;
    const echo = sent.current.indexOf(text);
    if (echo >= 0) {
      sent.current.splice(0, echo + 1);
      return;
    }
    // A real replacement, as a tap on another block makes, sets the
    // text the next keystroke counts its lines against. The sends it
    // outran can no longer echo, so drop them.
    typed.current = text;
    sent.current = [];
    const next = caretAfter(before, text, pending.current ?? at.current);
    intended.current = next;
    pending.current = next;
    setPlaced(next);
    at.current = next;
    setCaretNow(next);
  }, [text]);
  // The caret belongs to the session's open, not to every keystroke, so
  // the effect below acts only when the session changes. The mount's
  // first render already placed the caret, so the ref starts at it.
  const opened = React.useRef(session);

  React.useEffect(() => {
    input.current?.focus();
  }, []);

  React.useLayoutEffect(() => {
    if (opened.current === session) {
      return;
    }
    opened.current = session;
    const next = caret ?? text.length;
    at.current = next;
    intended.current = next;
    pending.current = next;
    setCaretNow(next);
    setPlaced(next);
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

  const change = (raw: string) => {
    // The text the app means to show. The page's newest text wins when
    // the field has not seen it yet; otherwise the ref carries the keys
    // that landed since the last render.
    const before = text !== seen.current ? text : typed.current;
    // The native field can be behind the app on the text or the caret.
    // Take the smaller of the two edits as the operator's key, then put
    // it where the app means it to go.
    const fromNative = editBetween(native.current, raw);
    const fromTyped = editBetween(before, raw);
    const edit =
      editSize(fromNative) < editSize(fromTyped) ? fromNative : fromTyped;
    const caret = pending.current ?? intended.current;
    const applied = applyEdit(before, caret, edit);
    const next = applied.text;
    native.current = raw;
    typed.current = next;
    intended.current = applied.caret;
    if (pending.current != null) {
      // The app still owns the caret from a replacement, so the key
      // moves the app's caret with it.
      pending.current = applied.caret;
    }
    if (next !== raw) {
      // The field was behind, so the app owns the caret for this key.
      pending.current = applied.caret;
      at.current = applied.caret;
      setCaretNow(applied.caret);
      setPlaced(applied.caret);
    }
    sent.current.push(next);
    if (sent.current.length > 8) {
      sent.current.shift();
    }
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
    sent.current.push(next.text);
    at.current = next.caret;
    intended.current = next.caret;
    pending.current = next.caret;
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
            // A caret the app placed is the one it means until the
            // native field confirms it. An older report from a key in
            // flight must not move the app's own caret.
            if (pending.current != null) {
              if (at.current === pending.current) {
                pending.current = null;
              }
            } else {
              intended.current = at.current;
            }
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
