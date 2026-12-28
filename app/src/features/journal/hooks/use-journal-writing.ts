import * as React from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  parseDailyNote,
  planEdit,
  timeLine,
  type EditTarget,
  type JournalBlock,
} from "@/lib/journal/format";
import {
  afterReadingBack,
  againstTheNote,
  answered,
  blockAt,
  blockText,
  caretAtBullet,
  caretAtLine,
  asNewBlock,
  asNewLines,
  editOf,
  erasedIn,
  failed,
  followingOwnSave,
  hasFailedTry,
  hasUnsavedText,
  isDeletion,
  knownMissing,
  landedAfter,
  landing,
  lineToName,
  locate,
  locateOnPage,
  lostBlock,
  mayHaveLanded,
  mayUndoAnotherWriter,
  openBlock,
  openNew,
  pruned,
  sameBullets,
  settled,
  standingOf,
  strayedFrom,
  takesALineOut,
  typed,
  untouched,
  withFoodTags,
  withLastTry,
  withoutDay,
  type DrawnBlock,
  type EditorState,
  type FoodCheck,
  type LinesToCheck,
  type Standing,
} from "@/lib/journal/writing";
import { findBlock, type BlockAddress } from "@/lib/journal/address";
import { readDailyNote } from "@/lib/journal/daily-note";
import { dropLine, keepLine, keptLines } from "@/lib/journal/kept-lines";
import { NoteChangedError, NoteUnreadableError } from "@/lib/vault/notes";
import { deferRead, vaultIdle } from "@/lib/vault/read-gate";
import { useVault } from "@/lib/vault/vault-provider";
import { useSaveJournal } from "@/stores/journal/mutations/use-save-journal";
import { cachedNote, journalKey, journalQueryOptions } from "@/stores/journal/query";
import { isoOf } from "@/utils/dates";
import {
  askMessage,
  checkMessage,
  failureMessage,
  savedMessage,
  undeletedMessage,
  type ToastText,
} from "@/features/journal/lib/labels";
import { nextDraftId } from "@/lib/drafts/draft-file";
import { useClock } from "./use-clock";

/** A blur and the tap that caused it both close a session. The second
    one waits this long, so one session is saved once. */
const CLOSE_GUARD_MS = 400;

/** A page with no reference list tags nothing. */
const NO_FOOD: FoodCheck = () => false;

function readsOf(notes: { data: string | undefined; fetchStatus: string }[]) {
  return notes.map(({ data, fetchStatus }) => ({ data, fetchStatus }));
}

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

class UnsureChangeError extends Error {
  constructor() {
    super("The note may have changed since.");
  }
}

type FailedLine = { day: string; error: unknown; lastStoodAt?: BlockAddress };
type WaitingLine = FailedLine & { id: number; asksAbout?: string; undeleted?: string };

let pageInCharge: object | null = null;

function takeCharge(page: object) {
  pageInCharge = page;
}

const NOT_SAVED_BEFORE_CLOSE = new Error("The app closed before it saved.");
const LINE_NOT_KEPT = new Error("This device has no room to keep it.");

function inFolder(state: EditorState, root: string | null): EditorState {
  return state.root != null || root == null ? state : { ...state, root };
}

function isElsewhere(state: EditorState, root: string): boolean {
  return state.root != null && state.root !== root;
}

type Flight = {
  id: number;
  text: string;
  from: EditTarget;
  ended: Promise<boolean>;
  unlanded: (state: EditorState) => EditorState;
};

function withoutFirst<T>(list: T[]): T[] {
  return list.length === 0 ? list : list.slice(1);
}

function namedIn(waiting: WaitingLine[]): WaitingLine | undefined {
  return waiting.find(({ asksAbout, undeleted }) => (undeleted ?? asksAbout) != null);
}

function toastText(waiting: WaitingLine[], today: string): ToastText {
  const named = namedIn(waiting);
  const others = waiting.length - 1;
  const day = named == null || named.day === today ? undefined : named.day;
  if (named?.undeleted != null) {
    return undeletedMessage(named.undeleted, others, day);
  }
  if (named?.asksAbout != null) {
    return askMessage(named.asksAbout, others, day);
  }
  return { message: failedMessage(waiting, today) };
}

function failedMessage(waiting: WaitingLine[], today: string): string {
  const last = waiting[waiting.length - 1];
  const others = waiting.map((line) => line.day).filter((day) => day !== last.day);
  return failureMessage(
    last.error,
    last.error instanceof NoteChangedError,
    last.day === today ? undefined : last.day,
    [...new Set(others)].filter((day) => day !== today).sort(),
  );
}

export type JournalToast = ToastText & { dismiss: () => void };
export type JournalFailure = JournalToast & { failedAt: number; retry: () => void };

export type JournalWriting = {
  day: string;
  /** The open session, or null when the page is only being read. */
  editor: EditorState | null;
  waiting: EditorState[];
  /** Bumped when a session opens, so the field takes focus again. */
  session: number;
  /** Where the caret lands when the session opens, or null for the end. */
  caret: number | null;
  /** The live clock, for a new block's rail. */
  clock: string;
  /** The lines that did not save, or null while each save runs. */
  failure: JournalFailure | null;
  /** A message that holds no unsaved text, or null. */
  toast: JournalToast | null;
  /** A tap on the blank rules or the bar's Add. */
  start: () => void;
  /** Add on this tab: a new session with `@` typed, so the list shows. */
  startMention: () => void;
  /** A tap on an old line: its block opens in place. */
  edit: (blocks: DrawnBlock[], ordinal: number, line: number) => void;
  setText: (text: string) => void;
  /** Return: save the line. */
  save: (text: string) => void;
  /** The keyboard going down, a tab switch, or a tap outside the page. */
  close: () => void;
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
  const failing = React.useRef(new Map<number, FailedLine>());
  const left = React.useRef(new Map<number, EditorState>());
  const turns = React.useRef(new Map<number, number>());
  const [waiting, setWaiting] = React.useState<WaitingLine[]>([]);
  const [failedAt, setFailedAt] = React.useState<number | null>(null);
  const [away, setAway] = React.useState<EditorState[]>([]);
  const showAway = React.useCallback(() => {
    const lines = [...left.current.values()];
    setAway((shown) =>
      shown.length === lines.length && shown.every((line, at) => line === lines[at]) ? shown : lines,
    );
  }, []);
  const page = React.useRef({});
  const vault = React.useRef({ root, isFood });
  const reopened = React.useRef(new Set<number>());
  const [savedDays, setSavedDays] = React.useState<string[]>([]);
  const [toCheck, setToCheck] = React.useState<(LinesToCheck & { day: string })[]>([]);
  const live = React.useRef((id: number): EditorState | undefined =>
    current.current?.id === id ? current.current : left.current.get(id),
  );
  const standing = React.useCallback(
    (id: number): Standing | null => {
      const state = live.current(id);
      const line = failing.current.get(id);
      const note = line == null ? undefined : cachedNote(client, vault.current.root, line.day);
      return state == null || line == null || note == null
        ? null
        : standingOf(state, note, vault.current.isFood, false, line.lastStoodAt);
    },
    [client],
  );
  const showWaiting = React.useCallback(() => {
    const lines = [...failing.current].map(([id, line]): WaitingLine => {
      const now = standing(id);
      const state = live.current(id);
      const note = cachedNote(client, vault.current.root, line.day);
      if (state != null && note != null) {
        const { standsAt } = erasedIn(state, parseDailyNote(note), vault.current.isFood, line.lastStoodAt);
        line.lastStoodAt = standsAt ?? line.lastStoodAt;
      }
      if (now?.kind === "undeleted") {
        return { ...line, id, undeleted: now.line };
      }
      const asksAbout =
        line.error instanceof UnsureChangeError && state != null ? lineToName(state) : undefined;
      return { ...line, id, asksAbout };
    });
    setWaiting((shown) => (shown.length === 0 && lines.length === 0 ? shown : lines));
  }, [client, standing]);
  const hideToastOfOpenLine = React.useCallback(() => {
    setSavedDays((days) => (days.length === 0 ? days : []));
    setToCheck(withoutFirst);
    if ([...failing.current.keys()].every((id) => !left.current.has(id))) {
      setFailedAt(null);
    }
  }, []);
  const commit = React.useCallback((state: EditorState | null) => {
    const next = state == null ? null : inFolder(state, vault.current.root);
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
    showAway();
  }, [showAway]);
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
        showAway();
      }
    },
    [showAway, update],
  );
  const calendar = React.useRef(today);
  const readNote = React.useRef<(noteDay: string) => Promise<string | null>>(async () => null);
  const inFlight = React.useRef<Flight | null>(null);
  const store = React.useRef((id: number, line: EditorState | undefined): boolean => {
    if (pageInCharge !== page.current) {
      return false;
    }
    const { isFood: tagsFood } = vault.current;
    if (line == null || !hasUnsavedText(line, tagsFood, failing.current.has(id))) {
      dropLine(id);
      return true;
    }
    const folder = line.root ?? vault.current.root;
    const lineDay = line.day ?? calendar.current;
    return folder != null && keepLine({ ...withFoodTags(line, tagsFood), root: folder, day: lineDay });
  });
  const keep = React.useRef((id: number) => {
    const line = live.current(id);
    const flight = inFlight.current;
    store.current(id, line != null && flight?.id === id ? flight.unlanded(line) : line);
  });
  const othersFollow = React.useRef((id: number, noteDay: string, before: string, after: string) => {
    const others = [...left.current.values()].filter(
      (line) => line.id !== id && (line.day ?? calendar.current) === noteDay,
    );
    for (const line of others) {
      const now = followingOwnSave(line, parseDailyNote(before), parseDailyNote(after));
      if (now !== line) {
        left.current.set(line.id, now);
        keep.current(line.id);
      }
    }
  });
  const wait = React.useCallback(
    (error: unknown, noteDay: string, id: number) => {
      const lastStoodAt = failing.current.get(id)?.lastStoodAt;
      failing.current.delete(id);
      failing.current.set(id, { day: noteDay, error, lastStoodAt });
      showWaiting();
      setFailedAt(nextDraftId());
    },
    [showWaiting],
  );
  const fail = React.useCallback(
    (
      error: unknown,
      noteDay: string,
      id: number,
      step: (state: EditorState) => EditorState,
    ) => {
      change(id, step);
      wait(error, noteDay, id);
    },
    [change, wait],
  );
  const tell = React.useCallback((noteDay: string, changed: LinesToCheck | null) => {
    if (changed != null) {
      setToCheck((earlier) => [...earlier, { ...changed, day: noteDay }]);
    }
  }, []);
  const land = React.useCallback(
    (id: number, noteDay: string, changed: LinesToCheck | null = null) => {
      failing.current.delete(id);
      showWaiting();
      tell(noteDay, changed);
      if (reopened.current.delete(id) && noteDay !== calendar.current) {
        setSavedDays((days) => [...new Set([...days, noteDay])].sort());
      }
    },
    [showWaiting, tell],
  );
  const forget = React.useCallback(
    (id: number, noteDay: string) => {
      land(id, noteDay);
      update(id, () => null);
      left.current.delete(id);
      dropLine(id);
      showAway();
    },
    [land, showAway, update],
  );
  const [session, setSession] = React.useState(0);
  const [caret, setCaret] = React.useState<number | null>(null);
  // The session a close already saved, and when. A blur and the tap
  // that caused it both end a session, and the second one must not save
  // again behind the first.
  const closing = React.useRef<{ id: number; at: number; text: string } | null>(null);
  const sessionIds = React.useRef(0);
  const nextId = () => {
    sessionIds.current = Math.max(sessionIds.current + 1, Date.now());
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
      const hasAsked =
        hasFailedTry(placed) || (failing.current.has(state.id) && state.tried == null);
      if (lost && !retrying && !hasAsked && untouched(placed, isFood)) {
        land(placed.id, noteDay);
        store.current(placed.id, undefined);
        return null;
      }
      const ask = () => {
        const error = isDeletion(state) ? new NoteChangedError(noteDay) : new UnsureChangeError();
        fail(error, noteDay, state.id, (now) => ({ ...now, strayed: true }));
        keep.current(state.id);
        return null;
      };
      const lastStoodAt = failing.current.get(state.id)?.lastStoodAt;
      const { kind } = standingOf(state, base, isFood, retrying, lastStoodAt);
      if (kind === "unsure" || kind === "undeleted") {
        return ask();
      }
      const changed = erasedIn(state, blocks, isFood, lastStoodAt).toCheck;
      if (lost && kind === "done") {
        change(state.id, answered);
        land(state.id, noteDay, changed);
        store.current(state.id, undefined);
        return null;
      }
      const { missing } = againstTheNote(placed, blocks, isFood);
      const isTextGone =
        untouched(placed, isFood) && missing.length > 0 && mayHaveLanded(state, placed, blocks);
      const fixed =
        retrying && isTextGone
          ? asNewLines(placed, missing)
          : lost && retrying
            ? asNewBlock(placed)
            : placed;
      if (retrying && isTextGone) {
        change(state.id, () => fixed);
      }
      const kept = fixed.base;
      const edit = editOf(fixed, clock, blocks, isFood);
      if (edit == null) {
        land(fixed.id, noteDay, changed);
        store.current(fixed.id, undefined);
        return null;
      }
      const plan = planEdit(base, edit);

      if (plan.outcome === "stale") {
        // The note moved under the page: read it again and keep the
        // text, so the next tap saves it where it now belongs.
        void client.invalidateQueries({ queryKey: key, exact: true });
        fail(new NoteChangedError(noteDay), noteDay, fixed.id, (now) =>
          strayedFrom(failed(now, fixed.target, base, edit, kept), blocks),
        );
        keep.current(fixed.id);
        return null;
      }
      if (
        !retrying &&
        failing.current.has(state.id) &&
        plan.outcome === "written" &&
        takesALineOut(base, plan.text) &&
        mayUndoAnotherWriter(state, placed, blocks)
      ) {
        return ask();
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
      const unlanded = (now: EditorState) => failed(now, fixed.target, base, edit, kept, landed);
      const writesNote = plan.outcome === "written" && root != null;
      if (writesNote && !store.current(fixed.id, unlanded(live.current(fixed.id) ?? fixed))) {
        fail(LINE_NOT_KEPT, noteDay, fixed.id, (now) => now);
        return null;
      }
      if (plan.outcome === "written" && edit.kind === "block") {
        const edited = findBlock(blocks, edit.at);
        for (const [id, { day: lineDay, lastStoodAt: stoodAt }] of failing.current) {
          const isSameBlock = stoodAt != null && lineDay === noteDay && findBlock(blocks, stoodAt) === edited;
          if (isSameBlock && standing(id)?.kind === "undeleted") {
            forget(id, noteDay);
          }
        }
      }
      change(fixed.id, (now) => settled(now, landed, edit, plan.text));
      if (plan.outcome === "unchanged") {
        // The note already says what the field says, so any earlier
        // failure is over. The session moves onto the block the save
        // went to, so the next one cannot write the line again.
        land(fixed.id, noteDay, changed);
        keep.current(fixed.id);
        return null;
      }

      void deferRead(client, key);
      client.setQueryData<string>(key, plan.text);
      const lands = (now: LinesToCheck | null) => {
        inFlight.current = null;
        land(fixed.id, noteDay, now);
        keep.current(fixed.id);
        othersFollow.current(fixed.id, noteDay, base, plan.text);
        resave.current(false);
        return true;
      };
      const ended = save({ day: noteDay, base, next: plan.text, edit }).then(
        () => lands(changed),
        async (error: unknown) => {
          // The page reads the note again before the retry, so the text
          // lands on the version Obsidian wrote.
          if (error instanceof NoteChangedError) {
            await client.invalidateQueries({ queryKey: key, exact: true });
          }
          inFlight.current = null;
          if (live.current(fixed.id) == null) {
            return false;
          }
          const wroteNothing =
            error instanceof NoteChangedError || error instanceof NoteUnreadableError;
          fail(error, noteDay, fixed.id, (now) => {
            if (!wroteNothing) {
              return unlanded(now);
            }
            return hasFailedTry(state) ? withLastTry(now, state) : knownMissing(unlanded(now));
          });
          const text = await readNote.current(noteDay).catch(() => null);
          if (live.current(fixed.id) == null) {
            return false;
          }
          if (text != null) {
            const now = parseDailyNote(text);
            const isGone =
              landed.kind === "new" && lostBlock(fixed, now) && standingOf(fixed, text, isFood).kind === "done";
            if (!wroteNothing && isGone) {
              change(fixed.id, (line) => settled(line, landed, edit, plan.text));
              return lands(erasedIn(state, now, isFood, lastStoodAt).toCheck);
            }
            change(fixed.id, (line) => strayedFrom(afterReadingBack(line, now), now));
            if (live.current(fixed.id)?.tried?.readBack === "landed") {
              tell(noteDay, changed);
              othersFollow.current(fixed.id, noteDay, base, text);
            }
          }
          keep.current(fixed.id);
          return false;
        },
      );
      inFlight.current = { id: fixed.id, text: fixed.text, from: fixed.target, ended, unlanded };
      return ended;
    },
    [change, client, clock, fail, forget, isFood, land, root, save, standing, tell, today],
  );

  const readWhenIdle = async (noteDay: string): Promise<string | null> => {
    if (root == null) {
      return null;
    }
    await vaultIdle(client);
    return readDailyNote(adapter, root, noteDay);
  };

  // A retry saves the session as it stands now, not as it stood when
  // the write failed.
  const latest = React.useRef(write);
  React.useEffect(() => {
    latest.current = write;
    readNote.current = readWhenIdle;
    calendar.current = today;
    vault.current = { root, isFood };
  });
  const lastTurn = React.useRef<Promise<unknown>>(Promise.resolve());
  const holdTurn = React.useRef((id: number, turn: Promise<boolean | null>) => {
    track(turns.current, id, 1);
    const ended = turn
      .catch((error: unknown) => {
        const line = live.current(id);
        if (line != null) {
          wait(error, line.day ?? calendar.current, id);
        }
        return false;
      })
      .finally(() => {
        track(turns.current, id, -1);
        if (!turns.current.has(id) && !failing.current.has(id)) {
          left.current.delete(id);
          showAway();
        }
      });
    lastTurn.current = ended;
    return ended;
  });
  const lostOnPage = (state: EditorState) => {
    const blocks = parseDailyNote(cachedNote(client, root, state.day ?? today) ?? "");
    return lostBlock(locateOnPage(state, blocks), blocks);
  };
  const latestLostOnPage = React.useRef(lostOnPage);
  React.useEffect(() => {
    latestLostOnPage.current = lostOnPage;
  });
  const writeLive = React.useRef((id: number, retrying = false): Promise<boolean> | null => {
    const state = live.current(id);
    if (state == null || pageInCharge !== page.current) {
      return null;
    }
    try {
      return latest.current(state, retrying);
    } catch (error) {
      return Promise.reject(error);
    }
  });
  const send = React.useRef((id: number, retrying = false): Promise<boolean | null> | null => {
    const refreshNote = async () => {
      const line = live.current(id);
      const key = journalKey(vault.current.root, line?.day ?? calendar.current);
      try {
        const text = await readNote.current(line?.day ?? calendar.current);
        if (text != null) {
          client.setQueryData<string>(key, text);
        }
      } catch (error) {
        const page = client.getQueryData<string>(key);
        const isTypedBack = line != null && failing.current.has(id) && untouched(line, vault.current.isFood);
        if (page == null || isTypedBack || (line != null && landedAfter(line, parseDailyNote(page)))) {
          throw error;
        }
      }
    };
    const state = live.current(id);
    const now = inFlight.current;
    if (!retrying && state != null && now?.id === id && sameBullets(now.text, state.text)) {
      return now.ended;
    }
    const stopsOnPage =
      !retrying && state != null && state === current.current && latestLostOnPage.current(state);
    if (turns.current.size === 0 && (!failing.current.has(id) || stopsOnPage)) {
      const writing = writeLive.current(id, retrying);
      return writing == null ? null : holdTurn.current(id, writing);
    }
    const before = lastTurn.current;
    const readThenWrite = async () => {
      await before;
      await refreshNote();
      return writeLive.current(id, retrying);
    };
    return holdTurn.current(id, readThenWrite());
  });
  const resave = React.useRef((retrying: boolean) => {
    for (const id of failing.current.keys()) {
      if (left.current.has(id)) {
        void send.current(id, retrying);
      }
    }
  });
  const endAnsweredWaits = React.useRef(() => {
    for (const [id, { day: lineDay }] of failing.current) {
      if (standing(id)?.kind !== "done") {
        continue;
      }
      const before = lastTurn.current;
      const readThenEnd = async () => {
        await before;
        if (!failing.current.has(id)) {
          return false;
        }
        const key = journalKey(vault.current.root, lineDay);
        const text = await readNote.current(lineDay).catch(() => null);
        if (text == null) {
          return false;
        }
        client.setQueryData<string>(key, text);
        if (standing(id)?.kind !== "done") {
          return false;
        }
        const landed = await writeLive.current(id);
        const asked = closing.current;
        if (asked?.id === id) {
          update(id, (now) => (now.text === asked.text ? null : now));
        }
        return landed;
      };
      void holdTurn.current(id, readThenEnd());
    }
  });
  const waitingDays = [...new Set(waiting.map((line) => line.day))];
  const readsOfWaiting = useQueries({
    queries: waitingDays.map((lineDay) => journalQueryOptions(adapter, root, lineDay, client)),
    combine: readsOf,
  });
  React.useEffect(() => showWaiting(), [showWaiting, readsOfWaiting]);
  React.useEffect(() => endAnsweredWaits.current(), [waiting]);
  const retryRef = React.useRef(() => {
    setFailedAt(null);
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
    (drawn: DrawnBlock[], drawnOrdinal: number, line: number) => {
      const tappedBlock = drawn[drawnOrdinal];
      const opens = tappedBlock?.opens;
      const waits = opens != null && "line" in opens;
      const note = parseDailyNote(cachedNote(client, root, day) ?? "");
      const { blocks, ordinal } =
        opens == null
          ? { blocks: drawn, ordinal: drawnOrdinal }
          : waits
            ? { blocks: note, ordinal: note.findLastIndex((block) => block.raw === tappedBlock.raw) }
            : { blocks: opens.note, ordinal: opens.ordinal };
      if (ordinal < 0 && !(waits && left.current.has(opens.line))) {
        return;
      }
      hideToastOfOpenLine();
      closing.current = null;
      const drawnAt = (state: EditorState) =>
        blockAt(blocks, locateOnPage(state, blocks).target) ??
        (inFlight.current?.id === state.id ? blockAt(blocks, inFlight.current.from) : null);
      const tapped =
        (waits ? left.current.get(opens.line) : undefined) ??
        [current.current, ...left.current.values()].find(
          (state) =>
            state != null &&
            (state.day ?? day) === day &&
            drawnAt(state) === ordinal,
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
        commit({ ...(own.target.kind === "new" ? locateOnPage(own, blocks) : own), text });
        setCaret(caretAtBullet(text, tappedBlock, line));
      }
      setSession((count) => count + 1);
    },
    [client, commit, day, hideToastOfOpenLine, root],
  );

  const setText = React.useCallback(
    (text: string) => {
      if (current.current != null) {
        commit(typedNow(current.current, text));
        keep.current(current.current.id);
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
      keep.current(current.current.id);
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

  React.useEffect(() => {
    takeCharge(page.current);
    if (root == null) {
      return;
    }
    const open = current.current;
    if (open != null) {
      commit(isElsewhere(open, root) ? null : open);
    }
    for (const [id, line] of left.current) {
      if (isElsewhere(line, root)) {
        left.current.delete(id);
        failing.current.delete(id);
        reopened.current.delete(id);
      } else {
        left.current.set(id, inFolder(line, root));
        keep.current(id);
      }
    }
    if (current.current != null) {
      keep.current(current.current.id);
    }
    showWaiting();
    showAway();
    const known = (id: number) => current.current?.id === id || left.current.has(id);
    const lines = keptLines(root).filter((line) => !known(line.id));
    if (lines.length === 0) {
      return;
    }
    for (const line of lines) {
      left.current.set(line.id, line);
      failing.current.set(line.id, { day: line.day, error: NOT_SAVED_BEFORE_CLOSE });
      reopened.current.add(line.id);
      sessionIds.current = Math.max(sessionIds.current, line.id);
    }
    showWaiting();
    showAway();
    setFailedAt(null);
    resave.current(false);
  }, [commit, root, showAway, showWaiting]);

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
        keep.current(next.id);
      }
    },
    [commit],
  );

  const dismissMessage = React.useCallback(() => {
    if (toCheck.length > 0) {
      setToCheck(withoutFirst);
      return;
    }
    setSavedDays([]);
  }, [toCheck]);
  const dismissFailure = React.useCallback(() => {
    const named = namedIn(waiting);
    if (named?.undeleted != null && standing(named.id)?.kind === "undeleted") {
      forget(named.id, named.day);
    }
    setFailedAt(null);
    setSavedDays([]);
  }, [forget, standing, waiting]);
  const tellsFailure = failedAt != null && waiting.length > 0;
  const failure = React.useMemo<JournalFailure | null>(
    () =>
      failedAt == null || waiting.length === 0
        ? null
        : {
            ...toastText(waiting, today),
            failedAt,
            retry: () => retryRef.current(),
            dismiss: dismissFailure,
          },
    [dismissFailure, failedAt, today, waiting],
  );
  const toast = React.useMemo<JournalToast | null>(() => {
    if (toCheck.length > 0) {
      const [{ lines, time, day: lineDay }] = toCheck;
      const text = checkMessage(lines, time, lineDay === today ? undefined : lineDay);
      return { ...text, dismiss: dismissMessage };
    }
    return tellsFailure || savedDays.length === 0
      ? null
      : { message: savedMessage(savedDays), dismiss: dismissMessage };
  }, [dismissMessage, savedDays, tellsFailure, toCheck, today]);

  return {
    day,
    editor,
    waiting: away,
    session,
    caret,
    clock,
    failure,
    toast,
    start,
    startMention,
    edit,
    setText,
    save: saveText,
    close,
    follow,
  };
}
