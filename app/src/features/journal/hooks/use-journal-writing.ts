import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  parseDailyNote,
  planEdit,
  timeLine,
  type EditTarget,
  type JournalBlock,
} from "@/lib/journal/format";
import {
  blockAt,
  blockText,
  caretAtBullet,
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
  sameBullets,
  settled,
  typed,
  untouched,
  withoutDay,
  type EditorState,
  type FoodCheck,
} from "@/lib/journal/writing";
import { readDailyNote } from "@/lib/journal/daily-note";
import { NoteChangedError } from "@/lib/vault/notes";
import { deferRead, vaultIdle } from "@/lib/vault/read-gate";
import { useVault } from "@/lib/vault/vault-provider";
import { useSaveJournal } from "@/stores/journal/mutations/use-save-journal";
import { cachedNote, journalKey } from "@/stores/journal/query";
import { isoOf } from "@/utils/dates";
import { failureMessage } from "../lib/labels";
import { useClock } from "./use-clock";

/** A blur and the tap that caused it both close a session. The second
    one waits this long, so one session is saved once. */
const CLOSE_GUARD_MS = 400;

/** A page with no reference list tags nothing. */
const NO_FOOD: FoodCheck = () => false;

function track(turns: Map<number, number>, id: number, step: number) {
  const count = (turns.get(id) ?? 0) + step;
  if (count > 0) {
    turns.set(id, count);
  } else {
    turns.delete(id);
  }
}

function typedNow(state: EditorState, text: string): EditorState {
  const now = new Date();
  return typed(state, text, timeLine(now), isoOf(now));
}

type WaitingLine = { day: string; error: unknown };

function toastMessage(waiting: WaitingLine[], today: string): string {
  const last = waiting[waiting.length - 1];
  const others = waiting.map((line) => line.day).filter((day) => day !== last.day);
  return failureMessage(
    last.error,
    last.error instanceof NoteChangedError,
    last.day === today ? undefined : last.day,
    [...new Set(others)].filter((day) => day !== today).sort(),
  );
}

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
  const { adapter, root } = useVault();
  const save = useSaveJournal(today);
  const clock = useClock();

  // The open session lives in a ref that every handler reads and writes
  // at once, and the state only draws it. A close or a tap in the same
  // frame as a Return then sees the block that Return wrote, not the
  // session as the last render left it.
  const current = React.useRef<EditorState | null>(null);
  const [editor, setEditor] = React.useState<EditorState | null>(null);
  const day = editor?.day ?? today;
  const failing = React.useRef(new Map<number, WaitingLine>());
  const left = React.useRef(new Map<number, EditorState>());
  const turns = React.useRef(new Map<number, number>());
  const [waiting, setWaiting] = React.useState<WaitingLine[]>([]);
  const [toastHidden, setToastHidden] = React.useState(false);
  const showWaiting = React.useCallback(() => {
    const lines = [...failing.current.values()];
    setWaiting((shown) => (shown.length === 0 && lines.length === 0 ? shown : lines));
  }, []);
  const hideToastOfOpenLine = React.useCallback(() => {
    if ([...failing.current.keys()].every((id) => !left.current.has(id))) {
      setToastHidden(true);
    }
  }, []);
  const commit = React.useCallback((next: EditorState | null) => {
    const was = current.current;
    const unsaved = was != null && (failing.current.has(was.id) || turns.current.has(was.id));
    if (unsaved && was.id !== next?.id) {
      left.current.set(was.id, was);
    }
    if (next != null) {
      left.current.delete(next.id);
    }
    current.current = next;
    setEditor(next);
  }, []);
  const live = React.useRef((id: number): EditorState | undefined =>
    current.current?.id === id ? current.current : left.current.get(id),
  );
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
  const change = React.useCallback(
    (id: number, step: (state: EditorState) => EditorState) => {
      update(id, step);
      const away = left.current.get(id);
      if (away != null) {
        left.current.set(id, step(away));
      }
    },
    [update],
  );
  const fail = React.useCallback(
    (
      error: unknown,
      noteDay: string,
      id: number,
      step: (state: EditorState) => EditorState,
    ) => {
      failing.current.delete(id);
      failing.current.set(id, { day: noteDay, error });
      showWaiting();
      setToastHidden(false);
      change(id, step);
    },
    [change, showWaiting],
  );
  const land = React.useCallback(
    (id: number) => {
      failing.current.delete(id);
      showWaiting();
    },
    [showWaiting],
  );
  const inFlight = React.useRef<{
    id: number;
    text: string;
    from: EditTarget;
    ended: Promise<boolean>;
  } | null>(null);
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
        land(placed.id);
        return null;
      }
      const fixed = lost && retrying ? asNewBlock(placed) : placed;
      const kept = fixed.base;
      const edit = editOf(fixed, clock, blocks, isFood);
      if (edit == null) {
        land(fixed.id);
        return null;
      }
      const plan = planEdit(base, edit);
      if (plan.outcome === "stale") {
        // The note moved under the page: read it again and keep the
        // text, so the next tap saves it where it now belongs.
        void client.invalidateQueries({ queryKey: key, exact: true });
        fail(new NoteChangedError(noteDay), noteDay, fixed.id, (now) =>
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
      change(fixed.id, (now) => settled(now, landed, edit, plan.text));
      if (plan.outcome === "unchanged") {
        // The note already says what the field says, so any earlier
        // failure is over. The session moves onto the block the save
        // went to, so the next one cannot write the line again.
        land(fixed.id);
        return null;
      }

      void deferRead(client, key);
      client.setQueryData<string>(key, plan.text);
      const ended = save({ day: noteDay, base, next: plan.text, edit }).then(
        () => {
          // The line landed, so the failure it was retried from is over.
          inFlight.current = null;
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
          inFlight.current = null;
          fail(error, noteDay, fixed.id, (now) =>
            failed(now, fixed.target, base, edit, kept, landed),
          );
          return false;
        },
      );
      inFlight.current = { id: fixed.id, text: fixed.text, from: fixed.target, ended };
      return ended;
    },
    [change, client, clock, fail, isFood, land, root, save, today],
  );

  const reread = async (noteDay: string) => {
    if (root == null) {
      return;
    }
    try {
      await vaultIdle(client);
      const text = await readDailyNote(adapter, root, noteDay);
      client.setQueryData<string>(journalKey(root, noteDay), text);
    } catch {
      return;
    }
  };

  // A retry saves the session as it stands now, not as it stood when
  // the write failed.
  const latest = React.useRef(write);
  const latestReread = React.useRef(reread);
  const calendar = React.useRef(today);
  React.useEffect(() => {
    latest.current = write;
    latestReread.current = reread;
    calendar.current = today;
  });
  const lastTurn = React.useRef<Promise<unknown>>(Promise.resolve());
  const holdTurn = React.useRef((id: number, turn: Promise<boolean | null>) => {
    track(turns.current, id, 1);
    const ended = turn.finally(() => {
      track(turns.current, id, -1);
      if (!turns.current.has(id) && !failing.current.has(id)) {
        left.current.delete(id);
      }
    });
    lastTurn.current = ended.catch(() => undefined);
    return ended;
  });
  const lostOnPage = (state: EditorState) => {
    const blocks = parseDailyNote(cachedNote(client, root, state.day ?? today) ?? "");
    return lostBlock(locate(state, blocks), blocks);
  };
  const latestLostOnPage = React.useRef(lostOnPage);
  React.useEffect(() => {
    latestLostOnPage.current = lostOnPage;
  });
  const send = React.useRef((id: number, retrying = false): Promise<boolean | null> | null => {
    const writeLive = () => {
      const state = live.current(id);
      return state == null ? null : latest.current(state, retrying);
    };
    const state = live.current(id);
    const now = inFlight.current;
    if (!retrying && state != null && now?.id === id && sameBullets(now.text, state.text)) {
      return now.ended;
    }
    const stopsOnPage =
      !retrying && state != null && state === current.current && latestLostOnPage.current(state);
    if (turns.current.size === 0 && (!failing.current.has(id) || stopsOnPage)) {
      const writing = writeLive();
      return writing == null ? null : holdTurn.current(id, writing);
    }
    const before = lastTurn.current;
    const readThenWrite = async () => {
      await before;
      await latestReread.current(live.current(id)?.day ?? calendar.current);
      return writeLive();
    };
    return holdTurn.current(id, readThenWrite());
  });
  const resave = React.useRef((retrying: boolean) => {
    for (const id of failing.current.keys()) {
      const waitsItsTurn = turns.current.has(id) && !retrying;
      if (left.current.has(id) && !waitsItsTurn) {
        void send.current(id, retrying);
      }
    }
  });
  const retryRef = React.useRef(() => {
    setToastHidden(true);
    resave.current(true);
    const open = current.current;
    if (open != null && failing.current.has(open.id)) {
      void send.current(open.id, true);
    }
  });

  const start = React.useCallback(() => {
    hideToastOfOpenLine();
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
  }, [commit, hideToastOfOpenLine]);

  const startMention = React.useCallback(() => {
    hideToastOfOpenLine();
    closing.current = null;
    // Add starts a new line even while another is open, so the session
    // in the way saves first, as a tap on another line does.
    if (current.current != null) {
      void send.current(current.current.id);
    }
    commit({ ...openNew(null, nextId()), text: "@" });
    setCaret(1);
    setSession((count) => count + 1);
  }, [commit, hideToastOfOpenLine]);

  const edit = React.useCallback(
    (blocks: JournalBlock[], ordinal: number, line: number) => {
      hideToastOfOpenLine();
      closing.current = null;
      const drawnAt = (state: EditorState) =>
        blockAt(blocks, locate(state, blocks).target) ??
        (inFlight.current?.id === state.id ? blockAt(blocks, inFlight.current.from) : null);
      const tapped = [current.current, ...left.current.values()].find(
        (state) => state != null && (state.day ?? day) === day && drawnAt(state) === ordinal,
      );
      // The session that was open saves before another line takes its
      // place, so a tap never drops what was typed.
      if (current.current != null) {
        void send.current(current.current.id);
      }
      const unsaved = tapped != null && (turns.current.has(tapped.id) || failing.current.has(tapped.id));
      const own = unsaved ? live.current(tapped.id) : undefined;
      if (own == null) {
        commit(openBlock(blocks, ordinal, nextId(), day));
        setCaret(caretAtLine(blockText(blocks[ordinal]), line));
      } else {
        const text = own.text.trimEnd();
        commit({ ...(own.target.kind === "new" ? locate(own, blocks) : own), text });
        setCaret(caretAtBullet(text, blocks[ordinal], line));
      }
      setSession((count) => count + 1);
    },
    [commit, day, hideToastOfOpenLine],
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
      void send.current(current.current.id);
    },
    [commit],
  );

  const end = React.useCallback(
    (open: EditorState) => {
      const asked = { id: open.id, at: Date.now(), text: open.text };
      closing.current = asked;
      const pending = send.current(open.id);
      if (pending == null) {
        closing.current = null;
        commit(null);
        return;
      }
      void pending.then((landed) => {
        if (closing.current !== asked) {
          return;
        }
        update(open.id, (now) => {
          const leaves = landed !== false || now.day !== calendar.current;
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
      closing.current.text === open.text &&
      Date.now() - closing.current.at < CLOSE_GUARD_MS
    ) {
      return;
    }
    end(open);
  }, [end]);

  React.useEffect(() => {
    resave.current(false);
    const open = current.current;
    if (open?.day == null || open.day === today) {
      return;
    }
    const atRest = closing.current?.id === open.id && closing.current.text === open.text;
    if (atRest) {
      end(open);
      return;
    }
    const freed = withoutDay(open);
    if (freed !== open) {
      commit(freed);
    }
  }, [commit, end, today]);

  const follow = React.useCallback(
    (blocks: JournalBlock[]) => {
      const open = current.current;
      if (
        open == null ||
        failing.current.has(open.id) ||
        turns.current.has(open.id)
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

  const dismiss = React.useCallback(() => setToastHidden(true), []);
  const toast = React.useMemo<JournalToast | null>(
    () =>
      toastHidden || waiting.length === 0
        ? null
        : { message: toastMessage(waiting, today), retry: () => retryRef.current(), dismiss },
    [dismiss, toastHidden, today, waiting],
  );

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
