import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  parseDailyNote,
  planEdit,
  timeLine,
  type JournalBlock,
} from "@/lib/journal/format";
import {
  blockText,
  caretAtLine,
  asNewBlock,
  editOf,
  failed,
  landing,
  locate,
  lostBlock,
  openBlock,
  openNew,
  pruned,
  settled,
  typed,
  untouched,
  type EditorState,
  type FoodCheck,
} from "@/lib/journal/writing";
import { NoteChangedError } from "@/lib/vault/notes";
import { deferRead } from "@/lib/vault/read-gate";
import { useVault } from "@/lib/vault/vault-provider";
import { useSaveJournal } from "@/stores/journal/mutations/use-save-journal";
import { cachedNote, journalKey } from "@/stores/journal/query";
import { useKeepNotesRead } from "@/stores/journal/use-journal-note";
import { isoOf } from "@/utils/dates";
import { failureMessage } from "../lib/labels";
import { useClock } from "./use-clock";

/** A blur and the tap that caused it both close a session. The second
    one waits this long, so one session is saved once. */
const CLOSE_GUARD_MS = 400;

/** A page with no reference list tags nothing. */
const NO_FOOD: FoodCheck = () => false;

function track(saving: Map<number, number>, id: number, step: number) {
  const count = (saving.get(id) ?? 0) + step;
  if (count > 0) {
    saving.set(id, count);
  } else {
    saving.delete(id);
  }
}

function typedNow(state: EditorState, text: string): EditorState {
  const now = new Date();
  return typed(state, text, timeLine(now), isoOf(now));
}

function sameDays(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((day, index) => day === b[index]);
}

type Failure = { error: unknown; day: string };

export type JournalToast = {
  message: string;
  retry: () => void;
  dismiss: () => void;
};

export type JournalWriting = {
  day: string;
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
  edit: (blocks: JournalBlock[], ordinal: number, line: number) => void;
  setText: (text: string) => void;
  /** Return: save the line. */
  save: (text: string) => void;
  /** The keyboard going down, a tab switch, or a tap outside the page. */
  close: () => void;
  dismiss: () => void;
  follow: (blocks: JournalBlock[]) => void;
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
  today: string,
  isFood: FoodCheck = NO_FOOD,
): JournalWriting {
  const client = useQueryClient();
  const { root } = useVault();
  const save = useSaveJournal(today);
  const clock = useClock();

  // The open session lives in a ref that every handler reads and writes
  // at once, and the state only draws it. A close or a tap in the same
  // frame as a Return then sees the block that Return wrote, not the
  // session as the last render left it.
  const current = React.useRef<EditorState | null>(null);
  const [editor, setEditor] = React.useState<EditorState | null>(null);
  const day = editor?.day ?? today;
  const [failure, setFailure] = React.useState<Failure | null>(null);
  const failing = React.useRef(new Map<number, string>());
  const [failingDays, setFailingDays] = React.useState<string[]>([]);
  useKeepNotesRead(failingDays.filter((failed) => failed !== today));
  const showFailingDays = React.useCallback(() => {
    const days = [...new Set(failing.current.values())].sort();
    setFailingDays((shown) => (sameDays(shown, days) ? shown : days));
  }, []);
  const stranded = React.useRef(new Map<number, EditorState>());
  const saving = React.useRef(new Map<number, number>());
  const commit = React.useCallback((next: EditorState | null) => {
    const was = current.current;
    if (was != null && was.id !== next?.id && failing.current.has(was.id)) {
      stranded.current.set(was.id, was);
    }
    current.current = next;
    setEditor(next);
  }, []);
  /** A change to one session, dropped when another has taken its place. */
  const update = React.useCallback(
    (id: number, change: (state: EditorState) => EditorState | null) => {
      const now = current.current;
      if (now != null && now.id === id) {
        commit(change(now));
      }
    },
    [commit],
  );
  const fail = React.useCallback(
    (
      error: unknown,
      noteDay: string,
      last: EditorState,
      change: (state: EditorState) => EditorState,
    ) => {
      const { id } = last;
      failing.current.set(id, noteDay);
      showFailingDays();
      setFailure({ error, day: noteDay });
      const now = current.current;
      if (now != null && now.id === id) {
        commit(change(now));
        return;
      }
      stranded.current.set(id, change(stranded.current.get(id) ?? last));
    },
    [commit, showFailingDays],
  );
  const land = React.useCallback(
    (id: number) => {
      failing.current.delete(id);
      stranded.current.delete(id);
      showFailingDays();
      setFailure(null);
    },
    [showFailingDays],
  );
  const [session, setSession] = React.useState(0);
  const [caret, setCaret] = React.useState<number | null>(null);
  // The session a close already saved, and when. A blur and the tap
  // that caused it both end a session, and the second one must not save
  // again behind the first.
  const closing = React.useRef<{ id: number; at: number; text: string } | null>(null);
  const sessionIds = React.useRef(0);
  const nextId = () => {
    sessionIds.current += 1;
    return sessionIds.current;
  };

  const write = React.useCallback(
    (state: EditorState, retrying = false): Promise<boolean> | null => {
      const noteDay = state.day ?? today;
      const key = journalKey(root, noteDay);
      const base = cachedNote(client, root, noteDay) ?? "";
      const blocks = parseDailyNote(base);
      const placed = locate(state, blocks);
      const lost = lostBlock(placed, blocks);
      if (lost && !retrying && untouched(placed, isFood)) {
        return null;
      }
      const fixed = lost && retrying ? asNewBlock(placed) : placed;
      const kept = fixed.base;
      const edit = editOf(fixed, clock, blocks, isFood);
      if (edit == null) {
        return null;
      }
      const plan = planEdit(base, edit);
      if (plan.outcome === "stale") {
        // The note moved under the page: read it again and keep the
        // text, so the next tap saves it where it now belongs.
        void client.invalidateQueries({ queryKey: key, exact: true });
        fail(new NoteChangedError(noteDay), noteDay, fixed, (now) =>
          failed(now, fixed.target, base, edit, kept),
        );
        return null;
      }
      // The block the edit landed on: an append makes the note's last
      // one, and a retry that found its line stays on that block.
      const landed = landing(
        fixed.target,
        edit,
        plan.text,
        blocks.length,
        plan.outcome === "written",
      );
      if (plan.outcome === "unchanged") {
        // The note already says what the field says, so any earlier
        // failure is over. The session moves onto the block the save
        // went to, so the next one cannot write the line again.
        land(fixed.id);
        update(fixed.id, (now) => settled(now, landed, edit, plan.text));
        return null;
      }

      void deferRead(client, key);
      client.setQueryData<string>(key, plan.text);
      const after = settled(fixed, landed, edit, plan.text);
      update(fixed.id, (now) => settled(now, landed, edit, plan.text));
      track(saving.current, fixed.id, 1);
      return save({ day: noteDay, base, next: plan.text, edit }).then(
        () => {
          // The line landed, so the failure it was retried from is over.
          track(saving.current, fixed.id, -1);
          land(fixed.id);
          resave.current(false);
          return true;
        },
        async (error: unknown) => {
          // The page reads the note again before the retry, so the text
          // lands on the version Obsidian wrote.
          if (error instanceof NoteChangedError) {
            await client.invalidateQueries({ queryKey: key, exact: true });
          }
          fail(error, noteDay, after, (now) =>
            failed(now, fixed.target, base, edit, kept),
          );
          track(saving.current, fixed.id, -1);
          return false;
        },
      );
    },
    [client, clock, fail, isFood, land, root, save, today, update],
  );

  // A retry saves the session as it stands now, not as it stood when
  // the write failed.
  const latest = React.useRef(write);
  const calendar = React.useRef(today);
  React.useEffect(() => {
    latest.current = write;
    calendar.current = today;
  });
  const resave = React.useRef((retrying: boolean) => {
    const waiting = [...stranded.current.values()];
    stranded.current.clear();
    for (const state of waiting) {
      latest.current(state, retrying);
    }
  });
  const retryRef = React.useRef(() => {
    const open = current.current;
    const openFailed = open != null && failing.current.has(open.id);
    if (stranded.current.size === 0 && !openFailed) {
      return;
    }
    setFailure(null);
    resave.current(true);
    if (openFailed) {
      latest.current(open, true);
    }
  });

  const start = React.useCallback(() => {
    setFailure(null);
    closing.current = null;
    if (current.current != null) {
      // Writing already: a tap on the blank rules puts the caret on the
      // bottom line.
      setCaret(current.current.text.length);
      setSession((count) => count + 1);
      return;
    }
    commit(openNew(null, nextId()));
    setCaret(null);
    setSession((count) => count + 1);
  }, [commit]);

  const startMention = React.useCallback(() => {
    setFailure(null);
    closing.current = null;
    // Add starts a new line even while another is open, so the session
    // in the way saves first, as a tap on another line does.
    if (current.current != null) {
      latest.current(current.current);
    }
    commit({ ...openNew(null, nextId()), text: "@" });
    setCaret(1);
    setSession((count) => count + 1);
  }, [commit]);

  const edit = React.useCallback(
    (blocks: JournalBlock[], ordinal: number, line: number) => {
      setFailure(null);
      closing.current = null;
      // The session that was open saves before another line takes its
      // place, so a tap never drops what was typed.
      if (current.current != null) {
        latest.current(current.current);
      }
      commit(openBlock(blocks, ordinal, nextId(), day));
      setCaret(caretAtLine(blockText(blocks[ordinal]), line));
      setSession((count) => count + 1);
    },
    [commit, day],
  );

  const setText = React.useCallback(
    (text: string) => {
      if (current.current != null) {
        commit(typedNow(current.current, text));
      }
    },
    [commit],
  );

  const saveText = React.useCallback(
    (text: string) => {
      if (current.current == null) {
        return;
      }
      commit(typedNow(current.current, text));
      void latest.current(current.current);
    },
    [commit],
  );

  const end = React.useCallback(
    (open: EditorState) => {
      closing.current = { id: open.id, at: Date.now(), text: open.text };
      const pending = latest.current(open);
      if (pending == null) {
        closing.current = null;
        commit(null);
        return;
      }
      void pending.then((landed) => {
        update(open.id, (now) => {
          const leaves = landed || now.day !== calendar.current;
          return leaves && now.text === open.text ? null : now;
        });
      });
    },
    [commit, update],
  );

  // A close saves the rest. When that write fails the session stays
  // open with its text, so the line can be saved again after the page
  // reads the note anew.
  const close = React.useCallback(() => {
    const open = current.current;
    if (open == null) {
      return;
    }
    if (
      closing.current != null &&
      closing.current.id === open.id &&
      Date.now() - closing.current.at < CLOSE_GUARD_MS
    ) {
      return;
    }
    end(open);
  }, [end]);

  React.useEffect(() => {
    const open = current.current;
    const atRest =
      open != null &&
      closing.current?.id === open.id &&
      closing.current.text === open.text;
    if (atRest && open.day !== today) {
      end(open);
    }
  }, [end, today]);

  const follow = React.useCallback(
    (blocks: JournalBlock[]) => {
      const open = current.current;
      if (
        open == null ||
        failing.current.has(open.id) ||
        saving.current.has(open.id)
      ) {
        return;
      }
      const next = pruned(locate(open, blocks), blocks);
      if (next !== open) {
        commit(next);
      }
    },
    [commit],
  );

  const dismiss = React.useCallback(() => setFailure(null), []);
  const toast = React.useMemo<JournalToast | null>(() => {
    if (failure == null) {
      return null;
    }
    return {
      message: failureMessage(
        failure.error,
        failure.error instanceof NoteChangedError,
        failure.day === today ? undefined : failure.day,
      ),
      retry: () => retryRef.current(),
      dismiss,
    };
  }, [dismiss, failure, today]);

  return {
    day,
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
    dismiss,
    follow,
  };
}
