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
/**
 * A key in flight of a write lands within a frame of it, or a few under
 * load. The operator needs longer than this to see the written text and
 * press a key on it.
 */
const FLIGHT_MS = 250;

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
  // The field holds the app's text: the session's lines, and nothing
  // another app wrote. `typed` is that text as the field last sent it.
  // When the app writes the input itself, as a session opens or a pick
  // lands, `ahead` holds the caret the app put there until the input
  // takes it. A key that arrives before then goes to that caret, so
  // `prev` keeps the text the field still holds.
  const at = React.useRef(caret ?? text.length);
  const [caretNow, setCaretNow] = React.useState(caret ?? text.length);
  const typed = React.useRef(text);
  const prev = React.useRef<string | null>(null);
  const ahead = React.useRef<number | null>(null);
  // The texts this field sent up that the page has not echoed yet. A
  // keystroke's echo can land after the next key's change, so the newest
  // sent text alone would read that older echo as another app's write.
  const sent = React.useRef<string[]>([]);
  // The text the page last showed the field.
  const seen = React.useRef(text);
  // When the app last wrote the field, so a key on a tie can tell
  // whether it left before the field could show that write. `took` is
  // the field reporting `meant`, the caret that write put there.
  const wrote = React.useRef(0);
  const took = React.useRef(false);
  const meant = React.useRef<number | null>(null);
  // The app's own caret, put on the field. When the field already holds
  // that caret there is nothing to assert, so a later tap is the
  // operator's and not an echo of a place the app meant.
  const place = (next: number) => {
    wrote.current = Date.now();
    took.current = false;
    meant.current = next;
    ahead.current = next === at.current ? null : next;
    at.current = next;
    setCaretNow(next);
    setPlaced(next);
  };
  // A tap or a pick replaces the field's text, and the caret follows
  // the line the session opens on. A keystroke's own echo is not a
  // replacement: the native input already holds the caret for it, and
  // moving it would reorder the keys typed after it.
  React.useLayoutEffect(() => {
    if (text === seen.current) {
      return;
    }
    const before = seen.current;
    seen.current = text;
    const echo = sent.current.indexOf(text);
    if (echo >= 0) {
      // The page shows a text the field sent. The key that sent it
      // already said which text the field still holds.
      sent.current.splice(0, echo + 1);
      return;
    }
    // A real replacement, as a tap on another block makes, sets the
    // text the next keystroke counts its lines against. The sends it
    // outran can no longer echo, so drop them.
    prev.current = typed.current;
    typed.current = text;
    sent.current = [];
    place(caretAfter(before, text, ahead.current ?? at.current));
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
    place(caret ?? text.length);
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
    // The page's newest text wins when the field has not seen it yet;
    // otherwise the ref carries the keys that landed since the last render.
    const before = text !== seen.current ? text : typed.current;
    // The field took the write and the operator has had time to see
    // it, so no key is in flight from the text before it.
    if (took.current && Date.now() - wrote.current >= FLIGHT_MS) {
      prev.current = null;
    }
    // The field reports its key against the text it holds. That is the
    // app's text, except for a key still in flight when the app wrote
    // the input: then the report is against the text before the write,
    // and the smaller run says which one it is. Within a flight of the
    // write, before the field reports the caret the write put there, a
    // tie or one plain key against the older text is the key in flight.
    // A Return in flight then keeps the app's line. A report equal to
    // the older text is no key on it, since a key changes its text.
    const fromPrev =
      prev.current == null || prev.current === raw
        ? null
        : editBetween(prev.current, raw);
    const fromShown = editBetween(before, raw);
    const flying = !took.current && Date.now() - wrote.current < FLIGHT_MS;
    const behind =
      fromPrev != null &&
      (editSize(fromPrev) < editSize(fromShown) ||
        (flying &&
          (editSize(fromPrev) === editSize(fromShown) ||
            fromPrev.deleted === "" ||
            fromPrev.inserted === "")));
    // A key in flight goes to the caret the app put there, so a tap or
    // a pick is not undone. It only inserts. A key that deletes, or
    // replaces as autocorrect does, named text that is gone or that the
    // app wrote over, so it does nothing.
    const key =
      behind && fromPrev != null
        ? {
            at: fromPrev.at,
            deleted: "",
            inserted: fromPrev.deleted === "" ? fromPrev.inserted : "",
          }
        : fromShown;
    const hold = behind ? (ahead.current ?? at.current) : ahead.current;
    let next = raw;
    if (hold != null) {
      const applied = applyEdit(before, hold, key);
      next = applied.text;
      if (next !== raw) {
        place(applied.caret);
      } else {
        // The key landed where the app's caret is, so the field and the
        // app agree on the text. The caret still moved with the key,
        // and a save that replaces the text must follow it from there.
        ahead.current = null;
        at.current = applied.caret;
      }
    } else {
      at.current = fromShown.at + fromShown.inserted.length;
    }
    // Until the field takes the text the app writes back, it holds the
    // text it just reported, so the next key in flight is read there.
    prev.current = next === raw ? null : raw;
    typed.current = next;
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
    // A key can land before the input takes the pick, on the text the
    // mention was typed on, so keep that text to read the key against.
    prev.current = typed.current;
    typed.current = next.text;
    sent.current.push(next.text);
    place(next.caret);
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
            if (at.current === meant.current) {
              took.current = true;
              meant.current = null;
            }
            // The field took the text the app wrote and put its own caret
            // somewhere in it. The app's caret is the one meant, so it
            // goes on again until the field reports it.
            if (ahead.current != null && at.current !== ahead.current) {
              setPlaced(ahead.current);
              return;
            }
            ahead.current = null;
            setPlaced(null);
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
