import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  bulletsOf,
  parseDailyNote,
  planEdit,
  type JournalBlock,
} from "@/lib/journal/format";
import {
  blockText,
  caretAtLine,
  editOf,
  nextTarget,
  openBlock,
  openNew,
  reverted,
  settled,
  typed,
  type EditorState,
  type FoodCheck,
} from "@/lib/journal/writing";
import { NoteChangedError } from "@/lib/vault/notes";
import { deferRead } from "@/lib/vault/read-gate";
import { useVault } from "@/lib/vault/vault-provider";
import { useSaveJournal } from "@/stores/journal/mutations/use-save-journal";
import { cachedNote, journalKey } from "@/stores/journal/query";
import { failureMessage } from "../lib/labels";
import { useClock } from "./use-clock";

/** A blur and the tap that caused it both close a session. The second
    one waits this long, so one session is saved once. */
const CLOSE_GUARD_MS = 400;

/** A page with no reference list tags nothing. */
const NO_FOOD: FoodCheck = () => false;

export type JournalToast = {
  message: string;
  retry: () => void;
  dismiss: () => void;
};

export type JournalWriting = {
  /** The open session, or null when the page is only being read. */
  editor: EditorState | null;
  /** Bumped when a session opens, so the field takes focus again. */
  session: number;
  /** Where the caret lands when the session opens, or null for the end. */
  caret: number | null;
  /** The live clock, for a new block's rail. */
  clock: string;
  /** The last failure, or null when there is nothing to report. */
  toast: JournalToast | null;
  /** A tap on the blank rules or the bar's Add. */
  start: () => void;
  /** Add on this tab: a new session with `@` typed, so the list shows. */
  startMention: () => void;
  /** A tap on an old line: its block opens in place. */
  edit: (block: JournalBlock, ordinal: number, line: number) => void;
  setText: (text: string) => void;
  /** Return: save the line. */
  save: (text: string) => void;
  /** The keyboard going down, a tab switch, or a tap outside the page. */
  close: () => void;
  dismiss: () => void;
};

/**
 * The page's writing state (ADR 20261127-journal-tap-to-write). A
 * session opens on a tap, saves on Return and on the keyboard going
 * down, and never asks for a Send. A save writes the line into the
 * cache in the same frame and the file behind it, through the same
 * plan, so the page shows what lands.
 *
 * A failed write keeps the text and raises the toast. A retry plans
 * again against the note as it is now, so an edit whose first try
 * landed writes nothing twice.
 */
export function useJournalWriting(
  day: string,
  isFood: FoodCheck = NO_FOOD,
): JournalWriting {
  const client = useQueryClient();
  const { root } = useVault();
  const key = journalKey(root, day);
  const save = useSaveJournal(day);
  const clock = useClock();

  const [editor, setEditor] = React.useState<EditorState | null>(null);
  const [session, setSession] = React.useState(0);
  const [caret, setCaret] = React.useState<number | null>(null);
  const [toast, setToast] = React.useState<JournalToast | null>(null);
  // The session a close already saved, and when. A blur and the tap
  // that caused it both end a session, and the second one must not save
  // again behind the first.
  const closing = React.useRef<{ id: number; at: number } | null>(null);
  const sessionIds = React.useRef(0);
  const nextId = () => {
    sessionIds.current += 1;
    return sessionIds.current;
  };

  const write = React.useCallback(
    (state: EditorState): Promise<boolean> | null => {
      const base = cachedNote(client, root, day) ?? "";
      const blocks = parseDailyNote(base);
      // A new line always appends its own block, even when one with the
      // same minute already sits at the end. Adopting that block turns
      // the line into a merge, which puts the newer line on top.
      const fixed =
        state.target.kind === "new"
          ? state
          : { ...state, target: nextTarget(blocks, state) };
      const edit = editOf(fixed, clock, blocks, isFood);
      if (edit == null) {
        return null;
      }
      const plan = planEdit(base, edit);
      if (plan.outcome === "stale") {
        // The note moved under the page: read it again and keep the
        // text, so the next tap saves it where it now belongs.
        void client.invalidateQueries({ queryKey: key, exact: true });
        setEditor((current) =>
          current == null || current.id !== fixed.id
            ? current
            : reverted(current, base),
        );
        setToast({
          message: failureMessage(new NoteChangedError(day), true),
          retry: () => retryRef.current(),
          dismiss: () => setToast(null),
        });
        return null;
      }
      if (plan.outcome === "unchanged") {
        // The note already says what the field says, so any earlier
        // failure is over.
        setToast(null);
        setEditor((current) =>
          current == null || current.id !== fixed.id
            ? current
            : settled(current, plan.text, bulletsOf(edit.lines)),
        );
        return null;
      }

      void deferRead(client, key);
      client.setQueryData<string>(key, plan.text);
      setEditor((current) =>
        current == null || current.id !== fixed.id
          ? current
          : settled(current, plan.text, bulletsOf(edit.lines)),
      );
      return save({ base, next: plan.text, edit }).then(
        () => {
          // The line landed, so the failure it was retried from is over.
          setToast(null);
          return true;
        },
        async (error: unknown) => {
          // The page reads the note again before the retry, so the text
          // lands on the version Obsidian wrote.
          if (error instanceof NoteChangedError) {
            await client.invalidateQueries({ queryKey: key, exact: true });
          }
          setEditor((current) =>
            current == null || current.id !== fixed.id
              ? current
              : reverted(current, base),
          );
          setToast({
            message: failureMessage(error, error instanceof NoteChangedError),
            retry: () => retryRef.current(),
            dismiss: () => setToast(null),
          });
          return false;
        },
      );
    },
    [client, clock, day, isFood, key, root, save],
  );

  // A retry saves the session as it stands now, not as it stood when
  // the write failed.
  const latest = React.useRef({ editor, write });
  React.useEffect(() => {
    latest.current = { editor, write };
  });
  const retryRef = React.useRef(() => {
    const { editor: current, write: again } = latest.current;
    if (current == null) {
      return;
    }
    setToast(null);
    again({ ...current, retry: true });
  });

  const start = React.useCallback(() => {
    setToast(null);
    closing.current = null;
    const current = latest.current.editor;
    if (current != null) {
      // Writing already: a tap on the blank rules puts the caret on the
      // bottom line.
      setCaret(current.text.length);
      setSession((count) => count + 1);
      return;
    }
    setEditor(openNew(null, nextId()));
    setCaret(null);
    setSession((count) => count + 1);
  }, []);

  const startMention = React.useCallback(() => {
    setToast(null);
    closing.current = null;
    // Add starts a new line even while another is open, so the session
    // in the way saves first, as a tap on another line does.
    const current = latest.current.editor;
    if (current != null) {
      latest.current.write(current);
    }
    setEditor({ ...openNew(null, nextId()), text: "@" });
    setCaret(1);
    setSession((count) => count + 1);
  }, []);

  const edit = React.useCallback(
    (block: JournalBlock, ordinal: number, line: number) => {
      setToast(null);
      closing.current = null;
      // The session that was open saves before another line takes its
      // place, so a tap never drops what was typed.
      const current = latest.current.editor;
      if (current != null) {
        latest.current.write(current);
      }
      setEditor(openBlock(block, ordinal, nextId()));
      setCaret(caretAtLine(blockText(block), line));
      setSession((count) => count + 1);
    },
    [],
  );

  const setText = React.useCallback(
    (text: string) => {
      setEditor((current) =>
        current == null ? current : typed(current, text, clock),
      );
    },
    [clock],
  );

  const saveText = React.useCallback((text: string) => {
    const current = latest.current.editor;
    if (current == null) {
      return;
    }
    const next = typed(current, text, clock);
    // The close that a Return can cause in the same tick reads the
    // session from the ref, so the ref takes the new text now.
    latest.current = { ...latest.current, editor: next };
    setEditor(next);
    void latest.current.write(next);
  }, [clock]);

  // A close saves the rest. When that write fails the session stays
  // open with its text, so the line can be saved again after the page
  // reads the note anew.
  const close = React.useCallback(() => {
    const current = latest.current.editor;
    if (current == null) {
      return;
    }
    const at = Date.now();
    if (
      closing.current != null &&
      closing.current.id === current.id &&
      at - closing.current.at < CLOSE_GUARD_MS
    ) {
      return;
    }
    closing.current = { id: current.id, at };
    const pending = latest.current.write(current);
    if (pending == null) {
      closing.current = null;
      setEditor(null);
      return;
    }
    void pending.then((landed) => {
      if (landed) {
        setEditor((now) => (now != null && now.id === current.id ? null : now));
      }
    });
  }, []);

  return {
    editor,
    session,
    caret,
    clock,
    toast,
    start,
    startMention,
    edit,
    setText,
    save: saveText,
    close,
    dismiss: () => setToast(null),
  };
}
