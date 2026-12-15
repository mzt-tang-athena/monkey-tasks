import type { TaskItem } from "@/types/task";

/**
 * Pure updates on the cached row list. The store gives a row its id
 * when the write lands. Until then an optimistic row holds a pending
 * id, and a landed write retires it in favour of the store's id, so a
 * screen, a route or a queued write that holds the old id still finds
 * the row. Its `rev` names the content a write put there.
 */

let pendingSeq = 0;

const PENDING = "pending://";

/** A provisional id for an optimistic row whose write has not landed. */
export function pendingId(): string {
  pendingSeq += 1;
  return `${PENDING}${pendingSeq}`;
}

/** Rows a write retired in favour of another, by id. */
const retired = new Map<string, string>();

/** The first id each retired row showed, which a screen keeps as its key. */
const origins = new Map<string, string>();

export function retireRow(from: string, to: string): void {
  if (from === to) {
    return;
  }
  retired.set(from, to);
  if (!origins.has(to)) {
    origins.set(to, origins.get(from) ?? from);
  }
  origins.delete(from);
}

/**
 * A key for a list that keeps a row mounted when its write lands and
 * the store gives it another id, so its entrance plays out.
 */
export function rowKey(id: string): string {
  return origins.get(id) ?? id;
}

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

/**
 * The id a store call takes for `id`: a pending id follows its retired
 * chain to the landed one, and any other id is already the store's.
 */
export function landedId(id: string): string {
  return id.startsWith(PENDING) ? liveRowId(id) : id;
}

function holderOf(rows: readonly TaskItem[], id: string): TaskItem | undefined {
  return (
    rows.find((row) => row.id === id) ??
    rows.find((row) => row.id === liveRowId(id))
  );
}

export function rowById(
  rows: readonly TaskItem[],
  id: string,
): TaskItem | undefined {
  return holderOf(rows, id);
}

/** The id a store call takes for a row the caller names by any id it held. */
export function resolveId(rows: readonly TaskItem[], id: string): string {
  return rowById(rows, id)?.id ?? landedId(id);
}

export function patchRow(
  rows: TaskItem[],
  id: string,
  change: (row: TaskItem) => TaskItem,
): TaskItem[] {
  const target = holderOf(rows, id);
  if (target == null) {
    return rows;
  }
  const updated = change(target);
  return updated === target
    ? rows
    : rows.map((row) => (row === target ? updated : row));
}

export function insertRow(rows: TaskItem[], row: TaskItem): TaskItem[] {
  return [...rows, row];
}

export function removeRow(rows: TaskItem[], id: string): TaskItem[] {
  const target = holderOf(rows, id);
  return target == null ? rows : rows.filter((row) => row !== target);
}

/**
 * Land a write's result while the row still holds the write's token. A
 * row a later tap moved on keeps that tap's content, and follows the
 * id the store gave the note.
 */
export function settleRow(
  rows: TaskItem[],
  id: string,
  token: string,
  result: TaskItem,
): TaskItem[] {
  return patchRow(rows, id, (row) => {
    retireRow(row.id, result.id);
    if (row.rev === token) {
      return result;
    }
    return row.id === result.id ? row : { ...row, id: result.id };
  });
}

/** Undo a failed write's optimistic step on the row that still holds its token. */
export function rollbackRow(
  rows: TaskItem[],
  id: string,
  token: string,
  previous: TaskItem,
): TaskItem[] {
  return patchRow(rows, id, (row) =>
    row.rev === token
      ? previous.id === row.id
        ? previous
        : { ...previous, id: row.id }
      : row,
  );
}
