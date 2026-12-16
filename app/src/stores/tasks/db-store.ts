import {
  exportFolders,
  nextRepeatId,
  noteRowId,
  readListRow,
  readTaskRow,
  taskIsDone,
  tickTask,
  untickTask,
  writeCells,
  type Clock,
  type Db,
  type DateOrDatetime,
  type RowId,
  type SuccessorCells,
  type TaskRow,
  type TaskRowPatch,
} from "@monkey-tasks/schemas";
import type { Press } from "@/lib/alerts/actions";
import { nestable } from "@/lib/task-db/nested";
import { updateProperty } from "@/lib/vault/frontmatter";
import { NoteChangedError } from "@/lib/vault/notes";
import { nowStamp } from "@/utils/dates";
import type { TaskEdit, TaskItem, WorkData, WorkPatch } from "@/types/task";
import type { NoteDraft } from "./capture-draft";
import {
  allCells,
  directoryOf,
  editedCells,
  freeName,
  itemOf,
  rowOfText,
  takenFiles,
  textOf,
  type Directory,
} from "./db-codec";
import { editedText, rescheduledText } from "@/lib/vault/edit-text";
import { occurrenceDraft } from "./evergreen-drafts";
import { applyPatchText } from "./patch";
import { taskRevision } from "./revision";
import { spawnContent, spawnFileName } from "./spawn";
import {
  donePatch,
  dropPatch,
  nextDue,
  spawnFields,
  statusFor,
  taskIsDropped,
} from "./task-domain";
import type {
  Applied,
  Cleared,
  DeletedTask,
  Moved,
  TaskSnapshot,
  TaskStore,
  TickInput,
  Toggled,
  Written,
} from "./task-store";

export type FaultPoint =
  | "after-row"
  | "after-next"
  | "after-complete"
  | "before-commit"
  | "after-commit";

export type DbHandle = { db: Db; clock: Clock };

export type StoreHooks = {
  delay(): Promise<void>;
  guard(op: "write" | "create" | "remove", fileName: string): void;
};

export type DbStoreOptions = {
  ringsAt: (task: TaskItem, base: number) => boolean;
  fault?: (point: FaultPoint) => void;
  hooks?: StoreHooks;
  openNow?: () => DbHandle;
};

type DbSnapshot = { id: string; name: string };

function isDbSnapshot(value: unknown): value is DbSnapshot {
  if (value == null || typeof value !== "object") {
    return false;
  }
  const entry = value as Partial<DbSnapshot>;
  return typeof entry.id === "string" && typeof entry.name === "string";
}

const GONE = "the task is gone";

type Ctx = DbHandle & {
  fault: NonNullable<DbStoreOptions["fault"]>;
  ringsAt: DbStoreOptions["ringsAt"];
  guard: StoreHooks["guard"];
};

function liveRow(ctx: Ctx, id: string): TaskRow {
  const row = readTaskRow(ctx.db, id as RowId);
  if (row === null || row.deleted) {
    throw new Error(GONE);
  }
  return row;
}

function publicItem(
  row: TaskRow,
  directory: Directory,
): TaskItem & { data: WorkData } {
  const item = itemOf(row, directory);
  if (item?.data == null) {
    throw new Error(`${row.name} could not be read as a task`);
  }
  return { ...item, data: item.data };
}

function itemById(ctx: Ctx, id: string): TaskItem & { data: WorkData } {
  return publicItem(liveRow(ctx, id), directoryOf(ctx.db));
}

function freshId(db: Db, kind: TaskRow["kind"], name: string): RowId {
  const folder = exportFolders[kind];
  for (let count = 0; ; count += 1) {
    const path =
      count === 0 ? `${folder}/${name}.md` : `${folder}/${name} ~${count}.md`;
    const id = noteRowId(path);
    const held = db.get<{ deleted: number }>(
      "SELECT deleted FROM tasks WHERE id=?",
      id,
    );
    if (held === undefined || held.deleted === 1) {
      return id;
    }
  }
}

function repoint(ctx: Ctx, from: RowId, to: RowId): void {
  const quoted = `%"${from}"%`;
  const ids = ctx.db.all<{ id: RowId }>(
    "SELECT id FROM tasks WHERE previous_id=? OR series_id=? OR blocked_by_ids LIKE ? OR after_ids LIKE ?",
    from,
    from,
    quoted,
    quoted,
  );
  const swap = (id: RowId): RowId => (id === from ? to : id);
  for (const { id } of ids) {
    const row = readTaskRow(ctx.db, id);
    if (row === null) {
      continue;
    }
    const cells: TaskRowPatch = {};
    if (row.previous_id === from) {
      cells.previous_id = to;
    }
    if (row.series_id === from) {
      cells.series_id = to;
    }
    if (row.blocked_by_ids.includes(from)) {
      cells.blocked_by_ids = row.blocked_by_ids.map(swap);
    }
    if (row.after_ids.includes(from)) {
      cells.after_ids = row.after_ids.map(swap);
    }
    writeCells(ctx.db, ctx.clock, "tasks", id, cells);
  }
}

function replaceRow(ctx: Ctx, row: TaskRow, after: TaskRow): RowId {
  const id = freshId(ctx.db, after.kind, after.name);
  writeCells(ctx.db, ctx.clock, "tasks", id, {
    ...allCells({ ...after, id }),
    deleted: false,
  });
  ctx.fault("after-row");
  writeCells(ctx.db, ctx.clock, "tasks", row.id, { deleted: true });
  repoint(ctx, row.id, id);
  return id;
}

function writeEdit(
  ctx: Ctx,
  row: TaskRow,
  edit: (text: string) => string,
): RowId {
  const { cells, after } = editedCells(row, edit, directoryOf(ctx.db));
  if (Object.keys(cells).length === 0) {
    return row.id;
  }
  ctx.guard("write", `${row.name}.md`);
  if (cells.kind !== undefined) {
    return replaceRow(ctx, row, after);
  }
  writeCells(ctx.db, ctx.clock, "tasks", row.id, cells);
  return row.id;
}

function successorOf(
  ctx: Ctx,
  row: TaskRow,
  item: TaskItem,
  due: string,
  at: Date,
): SuccessorCells {
  const directory = directoryOf(ctx.db);
  const input = { ...spawnFields(item, due, at), previous: row.name };
  const fileName = spawnFileName(input.title, due, takenFiles(directory));
  ctx.guard("create", fileName);
  const name = fileName.replace(/\.md$/, "");
  const parsed = rowOfText(
    row.id,
    name,
    spawnContent(input, nowStamp()),
    directory,
  );
  const extra = { ...parsed.extra };
  delete extra["_unresolved recurrence previous"];
  const {
    due: _due,
    deleted: _deleted,
    ...cells
  } = allCells({ ...parsed, previous_id: row.id, extra });
  return { due: due as DateOrDatetime, cells };
}

function liveSuccessor(
  ctx: Ctx,
  id: RowId,
  due: string | null,
): TaskRow | null {
  if (due === null) {
    return null;
  }
  const next = readTaskRow(ctx.db, nextRepeatId(id, due as DateOrDatetime));
  return next === null || next.deleted ? null : next;
}

function holdsEndState(task: TaskItem & { data: WorkData }, press: Press): boolean {
  switch (press.action.kind) {
    case "reschedule":
      return task.data.due === press.action.target;
    case "done":
      return taskIsDone(task.data);
    case "drop":
      return taskIsDropped(task.data);
  }
}

function tickDone(ctx: Ctx, id: string, input: TickInput): Toggled {
  const row = liveRow(ctx, id);
  const before = publicItem(row, directoryOf(ctx.db));
  const done = taskIsDone(before.data);
  if (done === (input.to === "done")) {
    return { before, after: before };
  }
  if (input.to === "open") {
    return untick(ctx, row, before, input.at);
  }
  const { cells } = editedCells(
    row,
    (text) => applyPatchText(text, donePatch(before, input.at)),
    directoryOf(ctx.db),
  );
  ctx.guard("write", `${row.name}.md`);
  const due = input.spawn ? nextDue(before, input.at) : null;
  const successor =
    due === null ? null : successorOf(ctx, row, before, due, input.at);
  const result = tickTask(ctx.db, ctx.clock, row.id, {
    parent: cells as TaskRowPatch & { completed: DateOrDatetime },
    successor,
    hook: ctx.fault,
  });
  if (!result.changed) {
    return { before, after: before };
  }
  const directory = directoryOf(ctx.db);
  const next =
    result.nextId === null ? null : readTaskRow(ctx.db, result.nextId);
  return {
    before,
    after: publicItem(liveRow(ctx, id), directory),
    ...(next === null ? {} : { successor: publicItem(next, directory) }),
  };
}

function untick(ctx: Ctx, row: TaskRow, before: TaskItem, at: Date): Toggled {
  const { cells } = editedCells(
    row,
    (text) =>
      applyPatchText(text, {
        completed: null,
        status: statusFor(before, "open"),
      }),
    directoryOf(ctx.db),
  );
  const due = nextDue(before, at);
  const next = liveSuccessor(ctx, row.id, due);
  const nextItem =
    next === null ? null : publicItem(next, directoryOf(ctx.db));
  ctx.guard("write", `${row.name}.md`);
  const result = untickTask(ctx.db, ctx.clock, row.id, {
    parent: cells as TaskRowPatch & { completed: null },
    nextDue: due as DateOrDatetime | null,
  });
  const after = itemById(ctx, row.id);
  if (result.removedId !== null && nextItem !== null) {
    return { before: before, after, removed: nextItem };
  }
  return {
    before: before,
    after,
    ...(result.keptId === null
      ? {}
      : { notice: "the next occurrence was edited, so both rows stay" }),
  };
}

type Dropped = { before: TaskItem; after: TaskItem; successor?: TaskItem };

function drop(ctx: Ctx, row: TaskRow, before: TaskItem, at: Date): Dropped {
  const id = writeEdit(ctx, row, (text) =>
    applyPatchText(text, dropPatch(before)),
  );
  const due = nextDue(before, at);
  const moved = liveRow(ctx, id);
  if (due !== null && liveSuccessor(ctx, id, due) === null) {
    const successor = successorOf(ctx, moved, before, due, at);
    writeCells(
      ctx.db,
      ctx.clock,
      "tasks",
      nextRepeatId(id, due as DateOrDatetime),
      { ...successor.cells, due: successor.due, deleted: false },
    );
  }
  const directory = directoryOf(ctx.db);
  const next = liveSuccessor(ctx, id, due);
  return {
    before,
    after: publicItem(moved, directory),
    ...(next === null ? {} : { successor: publicItem(next, directory) }),
  };
}

function pressedRow(ctx: Ctx, press: Press): TaskRow {
  const row = readTaskRow(ctx.db, press.taskId as RowId);
  if (row === null || !row.deleted || press.action.kind !== "drop") {
    return liveRow(ctx, press.taskId);
  }
  const directory = directoryOf(ctx.db);
  const replacement = ctx.db
    .all<{ id: RowId }>(
      "SELECT id FROM tasks WHERE deleted=0 AND kind='deeds' AND name=?",
      row.name,
    )
    .flatMap(({ id }) => readTaskRow(ctx.db, id) ?? [])
    .find((deed) => {
      const data = itemOf(deed, directory)?.data;
      return data != null && taskIsDropped(data);
    });
  return replacement ?? liveRow(ctx, press.taskId);
}

function applyPress(ctx: Ctx, press: Press): Applied | null {
  const row = pressedRow(ctx, press);
  const directory = directoryOf(ctx.db);
  const task = publicItem(row, directory);
  const at = new Date(press.at);
  if (holdsEndState(task, press)) {
    const next =
      press.action.kind === "reschedule"
        ? null
        : liveSuccessor(ctx, row.id, nextDue(task, at));
    return {
      before: null,
      after: task,
      successor: next === null ? undefined : publicItem(next, directory),
    };
  }
  if (taskIsDone(task.data) || taskIsDropped(task.data)) {
    return null;
  }
  if (press.base != null && !ctx.ringsAt(task, press.base)) {
    return null;
  }
  switch (press.action.kind) {
    case "reschedule": {
      const target = press.action.target;
      writeEdit(ctx, row, (text) => rescheduledText(text, task.data, target));
      return { before: task, after: itemById(ctx, row.id) };
    }
    case "done": {
      const settled = tickDone(ctx, row.id, {
        to: "done",
        spawn: true,
        at,
      });
      return {
        before: task,
        after: settled.after,
        successor: settled.successor,
      };
    }
    case "drop": {
      const dropped = drop(ctx, row, task, at);
      return { before: task, after: dropped.after, successor: dropped.successor };
    }
  }
}

function landDraft(ctx: Ctx, draft: NoteDraft): TaskItem {
  const directory = directoryOf(ctx.db);
  const stem = draft.fileName.replace(/\.md$/, "");
  const name = freeName(directory, stem);
  ctx.guard("create", `${name}.md`);
  const content =
    name === draft.name
      ? draft.content
      : updateProperty(draft.content, "title", draft.name);
  const row = rowOfText(
    "0".repeat(20) as RowId,
    name,
    content,
    directory,
  );
  const id = freshId(ctx.db, row.kind, name);
  writeCells(ctx.db, ctx.clock, "tasks", id, {
    ...allCells({ ...row, id }),
    deleted: false,
  });
  return itemById(ctx, id);
}

function snapshotOf(ctx: Ctx): TaskSnapshot {
  const directory = directoryOf(ctx.db);
  const tasks = ctx.db
    .all<{ id: RowId }>("SELECT id FROM tasks WHERE deleted=0 ORDER BY id")
    .flatMap(({ id }) => {
      const row = readTaskRow(ctx.db, id);
      return row === null ? [] : (itemOf(row, directory) ?? []);
    });
  const lists = ctx.db
    .all<{ id: RowId }>("SELECT id FROM lists WHERE deleted=0")
    .flatMap(({ id }) => readListRow(ctx.db, id) ?? [])
    .map((row) => ({ id: row.id, name: row.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { tasks, lists, broken: [] };
}

export function createDbTaskStore(
  open: () => Promise<DbHandle>,
  options: DbStoreOptions,
): TaskStore {
  let ready: Promise<Ctx> | null = null;
  let current: Ctx | null = null;
  const build = ({ db, clock }: DbHandle): Ctx => {
    current ??= {
      db: nestable(db),
      clock,
      fault: options.fault ?? (() => undefined),
      ringsAt: options.ringsAt,
      guard: (op, fileName) => options.hooks?.guard(op, fileName),
    };
    return current;
  };
  const handle = (): Promise<Ctx> => {
    ready ??= open().then(build, (error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  };
  const pause = (): Promise<void> => options.hooks?.delay() ?? Promise.resolve();
  const write = async <T>(run: (ctx: Ctx) => T): Promise<T> => {
    await pause();
    const ctx = await handle();
    const result = ctx.db.transaction(() => {
      const made = run(ctx);
      ctx.fault("before-commit");
      return made;
    });
    ctx.fault("after-commit");
    return result;
  };

  return {
    backing: "db",

    async load(signal?: AbortSignal): Promise<TaskSnapshot> {
      await pause();
      const ctx = await handle();
      if (signal?.aborted) {
        throw signal.reason;
      }
      return snapshotOf(ctx);
    },

    peek(): TaskSnapshot | null {
      try {
        if (current === null && options.openNow !== undefined) {
          build(options.openNow());
        }
        return current === null ? null : snapshotOf(current);
      } catch {
        return null;
      }
    },

    tick: (id: string, input: TickInput): Promise<Toggled> =>
      write((ctx) => tickDone(ctx, id, input)),

    patch: (id: string, patch: WorkPatch): Promise<Written> =>
      write((ctx) => {
        const row = liveRow(ctx, id);
        const before = publicItem(row, directoryOf(ctx.db));
        const landed = writeEdit(ctx, row, (text) =>
          applyPatchText(text, patch),
        );
        return { before, after: itemById(ctx, landed) };
      }),

    reorder: (changes: { id: string; order: number }[]): Promise<Moved[]> =>
      write((ctx) =>
        changes.map(({ id, order }) => {
          const row = liveRow(ctx, id);
          const before = publicItem(row, directoryOf(ctx.db));
          writeEdit(ctx, row, (text) => applyPatchText(text, { order }));
          ctx.fault("after-row");
          return { id, before, after: itemById(ctx, id) };
        }),
      ),

    create: (draft: NoteDraft): Promise<TaskItem> =>
      write((ctx) => landDraft(ctx, draft)),

    placeOccurrence: (
      evergreenId: string,
      due: string,
      created: string,
    ): Promise<TaskItem> =>
      write((ctx) => {
        const row = liveRow(ctx, evergreenId);
        const directory = directoryOf(ctx.db);
        const evergreen = publicItem(row, directory);
        const draft = occurrenceDraft(
          { ...evergreen, fileName: `${row.name}.md` },
          due,
          takenFiles(directory),
          created,
        );
        return landDraft(ctx, draft);
      }),

    saveEdit: (id: string, edit: TaskEdit, rev: string): Promise<Written> =>
      write((ctx) => {
        const row = liveRow(ctx, id);
        const directory = directoryOf(ctx.db);
        const before = publicItem(row, directory);
        const text = textOf(row, directory);
        if (taskRevision(text) !== rev) {
          throw new NoteChangedError(id);
        }
        const edited = editedText(before, edit, text);
        const titled =
          edit.name === before.name
            ? edited
            : updateProperty(edited, "title", edit.name);
        const landed = writeEdit(ctx, row, () => titled);
        return { before, after: itemById(ctx, landed) };
      }),

    remove: (id: string): Promise<DeletedTask> =>
      write((ctx) => {
        const row = liveRow(ctx, id);
        const item = publicItem(row, directoryOf(ctx.db));
        ctx.guard("remove", `${row.name}.md`);
        writeCells(ctx.db, ctx.clock, "tasks", row.id, { deleted: true });
        const snapshot: DbSnapshot = { id: row.id, name: row.name };
        return { row: item, snapshot };
      }),

    restore: (deleted: DeletedTask): Promise<TaskItem> =>
      write((ctx) => {
        const { snapshot } = deleted;
        if (!isDbSnapshot(snapshot)) {
          throw new Error("the deleted task is gone");
        }
        const row = readTaskRow(ctx.db, snapshot.id as RowId);
        if (row === null) {
          throw new Error("the deleted task is gone");
        }
        if (row.deleted) {
          const directory = directoryOf(ctx.db);
          const name = freeName(directory, row.name);
          writeCells(ctx.db, ctx.clock, "tasks", row.id, {
            deleted: false,
            ...(name === row.name ? {} : { name }),
          });
        }
        return itemById(ctx, row.id);
      }),

    clearCompleted: (tasks: TaskItem[]): Promise<Cleared> =>
      write((ctx) => {
        const removed: TaskItem[] = [];
        const kept: { task: TaskItem; message: string }[] = [];
        for (const task of tasks) {
          const row = readTaskRow(ctx.db, task.id as RowId);
          if (row === null || row.deleted) {
            kept.push({ task, message: "its task is gone" });
          } else if (row.completed === null) {
            kept.push({ task, message: "it was reopened" });
          } else {
            writeCells(ctx.db, ctx.clock, "tasks", row.id, { deleted: true });
            ctx.fault("after-row");
            removed.push(task);
          }
        }
        return {
          removed,
          kept: kept.map(({ task }) => task),
          notice:
            kept.length === 0
              ? undefined
              : `${kept.length} of ${tasks.length} completed tasks stayed: ${kept[0].message}`,
        };
      }),

    press: (given: Press): Promise<Applied | null> =>
      write((ctx) => applyPress(ctx, given)),

    async rows(ids: string[]): Promise<(TaskItem | null)[]> {
      await pause();
      const ctx = await handle();
      const directory = directoryOf(ctx.db);
      return ids.map((id) => {
        const row = readTaskRow(ctx.db, id as RowId);
        return row === null || row.deleted ? null : itemOf(row, directory);
      });
    },
  };
}
