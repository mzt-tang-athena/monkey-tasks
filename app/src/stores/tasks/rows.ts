import { isSameNote } from "@/lib/same-note";
import type { TaskItem } from "@/types/task";

/**
 * Pure updates on the cached row list. A row's `id` stays the same for
 * the whole session (ADR 0037): a screen, a route and a queued write
 * all find the row by it, while its `uri` can change under it.
 *
 * A write settles or rolls back a row only while the row still holds
 * the text that write put there. A later tap owns the row after that,
 * and its own write settles it. Nothing restores the whole list.
 */

/** The prefix of a row whose file does not exist yet. */
export const PENDING = "pending://";

let lastPending = 0;

/** A new provisional id, and uri, for a row whose file is not made yet. */
export function pendingId(): string {
  lastPending = Math.max(lastPending + 1, Date.now());
  return `${PENDING}${lastPending}`;
}

export function rowById(
  rows: readonly TaskItem[],
  id: string,
): TaskItem | undefined {
  return rows.find((row) => row.id === id);
}

/**
 * Rows a write retired in favour of another, by id. A tap that queued on
 * a pending row still lands on the row that survived in its place.
 */
const retired = new Map<string, string>();

/** Send every later use of `from` to `to`. One row's id won. */
export function retireRow(from: string, to: string): void {
  retired.set(from, to);
}

/** The id that holds this row now, after a retired one gave way. */
export function liveRowId(id: string): string {
  const seen = new Set<string>();
  let next = id;
  while (!seen.has(next)) {
    seen.add(next);
    const after = retired.get(next);
    if (after == null) {
      return next;
    }
    next = after;
  }
  return next;
}

/** Change one row. The list keeps its identity when nothing changes. */
export function patchRow(
  rows: TaskItem[],
  id: string,
  change: (row: TaskItem) => TaskItem,
): TaskItem[] {
  let changed = false;
  const next = rows.map((row) => {
    if (row.id !== id) {
      return row;
    }
    const updated = change(row);
    changed ||= updated !== row;
    return updated;
  });
  return changed ? next : rows;
}

export function insertRow(rows: TaskItem[], row: TaskItem): TaskItem[] {
  return [...rows, row];
}

export function removeRow(rows: TaskItem[], id: string): TaskItem[] {
  const next = rows.filter((row) => row.id !== id);
  return next.length === rows.length ? rows : next;
}

/**
 * Land a write's result on its row. While the row still holds `text`,
 * the text the write's optimistic step put there, the result replaces
 * it. A row a later tap moved on keeps that tap's text, and only
 * follows the file: its uri and file name.
 */
export function settleRow(
  rows: TaskItem[],
  id: string,
  text: string,
  result: TaskItem,
): TaskItem[] {
  return patchRow(rows, id, (row) => {
    if (row.text === text) {
      return { ...result, id };
    }
    if (row.uri === result.uri && row.fileName === result.fileName) {
      return row;
    }
    return { ...row, uri: result.uri, fileName: result.fileName };
  });
}

/**
 * Undo a failed write's optimistic step on its row. Only a row that
 * still holds `text` changes. It takes back the content it had before,
 * and keeps its current uri, which a capture may have moved since.
 */
export function rollbackRow(
  rows: TaskItem[],
  id: string,
  text: string,
  previous: TaskItem,
): TaskItem[] {
  return patchRow(rows, id, (row) =>
    row.text === text
      ? { ...previous, id, uri: row.uri, fileName: row.fileName }
      : row,
  );
}

const lastRowOfGoneId = new Map<string, TaskItem>();

/**
 * Give each row of a new read the id of the old row with the same uri.
 * A read names a row by its uri, so without this a captured row would
 * lose its provisional id, and a renamed row its first id, and an open
 * editor would lose its task.
 *
 * Ids stay unique, and an id stays with its note. A note that takes the
 * uri or the first name of another gets a new id, so an open sheet
 * closes instead of moving to it. When a read cannot tell the two notes
 * apart, the id goes to neither.
 */
export function carryIds(
  old: readonly TaskItem[] | undefined,
  next: TaskItem[],
): TaskItem[] {
  if (old == null) {
    return next;
  }
  const byUri = new Map(old.map((row) => [row.uri, row]));
  const byId = new Map(old.map((row) => [row.id, row]));
  const uris = new Set(next.map((row) => row.uri));
  const added = next.filter((row) => !byUri.has(row.uri));
  const kept = (row: TaskItem) => {
    if (row.id !== row.uri || row.uri.startsWith(PENDING)) {
      return row.id;
    }
    const first = byId.get(row.id);
    const was = byUri.get(row.uri) ?? (first != null && !uris.has(first.uri) ? first : null);
    if (was != null) {
      return isSameNote(was, row, added) ? was.id : null;
    }
    const left = first == null ? lastRowOfGoneId.get(row.id) : null;
    return left != null && isSameNote(left, row, next) ? left.id : null;
  };
  const taken = new Set([...byId.keys(), ...lastRowOfGoneId.keys()]);
  for (const row of next) {
    const id = kept(row);
    if (id != null) {
      taken.add(id);
    }
  }
  let changed = false;
  const rows = next.map((row) => {
    const id = kept(row);
    if (id === row.id || (id == null && !taken.has(row.id))) {
      return row;
    }
    changed = true;
    return { ...row, id: id ?? freshId(row.id, taken) };
  });
  const ids = new Set(rows.map((row) => row.id));
  old.filter(({ id }) => !ids.has(id)).forEach((row) => lastRowOfGoneId.set(row.id, row));
  return changed ? rows : next;
}

function freshId(base: string, taken: Set<string>): string {
  let count = 2;
  while (taken.has(`${base}#${count}`)) {
    count += 1;
  }
  const id = `${base}#${count}`;
  taken.add(id);
  return id;
}
