import type { TaskItem } from "@/types/task";

/**
 * Pure updates on the cached row list. A row's `id` stays the same for
 * the whole session: a screen, a route and a queued write all find the
 * row by it. Its `rev` names the content a write put there.
 */

let pendingSeq = 0;

/** A new provisional id for a row whose write has not landed yet. */
export function pendingId(): string {
  pendingSeq += 1;
  return `pending://${pendingSeq}`;
}

export function rowById(
  rows: readonly TaskItem[],
  id: string,
): TaskItem | undefined {
  return rows.find((row) => row.id === id);
}

/** Rows a write retired in favour of another, by id. */
const retired = new Map<string, string>();

export function retireRow(from: string, to: string): void {
  retired.set(from, to);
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

/** Land a write's result while the row still holds the write's token. */
export function settleRow(
  rows: TaskItem[],
  id: string,
  token: string,
  result: TaskItem,
): TaskItem[] {
  return patchRow(rows, id, (row) =>
    row.rev === token ? { ...result, id } : row,
  );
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
      ? previous.id === id
        ? previous
        : { ...previous, id }
      : row,
  );
}
