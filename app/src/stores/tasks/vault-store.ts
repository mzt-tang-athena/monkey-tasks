import { taskIsDone } from "@monkey-tasks/schemas";
import type { Press } from "@/lib/alerts/press-file";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { runInLane } from "@/lib/vault/lane";
import { NoteChangedError, createNote } from "@/lib/vault/notes";
import { saveTaskEdit } from "@/lib/vault/save-task-edit";
import type {
  TaskEdit,
  TaskItem,
  WorkData,
  WorkPatch,
} from "@/types/task";
import type { NoteDraft } from "./capture-draft";
import { captureFolder, loadVault } from "./load-vault";
import { occurrenceDraft } from "./evergreen-drafts";
import {
  completeTask,
  dropTask,
  findSuccessor,
  messageOf,
  patchTaskNote,
  rescheduleTask,
  spawnInput,
  SuccessorKeptError,
  type ReadTask,
} from "./task-actions";
import { ringsAt } from "./reminder-sync";
import {
  taskFromText,
  toPublicTask,
  type StoredTask,
} from "./task-notes";
import {
  nextDue,
  statusFor,
  taskIsDropped as isDropped,
} from "./task-domain";
import { isUntouchedSpawn } from "./spawn";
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
type VaultRecord = {
  uri: string;
  fileName: string;
  folder?: "deeds";
};

type VaultDirectory = {
  records: Map<string, VaultRecord>;
  idByUri: Map<string, string>;
  deleted: Map<string, { record: VaultRecord; text: string }>;
};

const directories = new WeakMap<VaultReader, VaultDirectory>();

function directoryFor(adapter: VaultReader | null | undefined): VaultDirectory {
  const key =
    adapter != null &&
    (typeof adapter === "object" || typeof adapter === "function")
      ? adapter
      : null;
  const existing = key == null ? undefined : directories.get(key);
  if (existing != null) {
    return existing;
  }
  const made: VaultDirectory = {
    records: new Map(),
    idByUri: new Map(),
    deleted: new Map(),
  };
  if (key != null) {
    directories.set(key, made);
  }
  return made;
}

function holdsEndState(task: ReadTask, press: Press): boolean {
  switch (press.action.kind) {
    case "reschedule":
      return task.data?.due === press.action.target;
    case "done":
      return taskIsDone(task.data);
    case "drop":
      return isDropped(task.data);
  }
}

async function readPressTask(
  adapter: VaultReader,
  taskId: string,
): Promise<{ task: ReadTask; taken: Set<string> }> {
  const entries = await adapter.list(adapter.parentOf(taskId));
  const entry = entries.find((candidate) => candidate.uri === taskId);
  if (entry == null) {
    throw new Error("the note is gone");
  }
  const text = await adapter.read(taskId);
  const task = taskFromText(
    {
      id: taskId,
      uri: taskId,
      fileName: entry.name,
      name: entry.name.replace(/\.md$/, ""),
    },
    text,
  );
  if (task?.data == null) {
    throw new Error(`${entry.name} has no readable frontmatter`);
  }
  return {
    task: { ...task, data: task.data },
    taken: new Set(entries.map((candidate) => candidate.name)),
  };
}

function publicKeptError(error: SuccessorKeptError): SuccessorKeptError {
  const kept = error.successor as StoredTask;
  return new SuccessorKeptError(error, error, toPublicTask(kept), error.message);
}

async function applyPress(
  adapter: VaultWriter,
  press: Press,
): Promise<Applied | null> {
  try {
    const { task, taken } = await readPressTask(adapter, press.taskId);
    if (holdsEndState(task, press)) {
      const found =
        press.action.kind === "reschedule"
          ? null
          : await findSuccessor(adapter, task, new Date(press.at));
      return {
        before: null,
        after: toPublicTask(task),
        successor: found == null ? undefined : toPublicTask(found),
      };
    }
    if (taskIsDone(task.data) || isDropped(task.data)) {
      return null;
    }
    if (press.base != null && !ringsAt(toPublicTask(task), press.base)) {
      return null;
    }
    const when = new Date(press.at);
    switch (press.action.kind) {
      case "reschedule": {
        const written = await rescheduleTask(adapter, task, press.action.target);
        return {
          before: {
            ...toPublicTask(written.before),
            data: written.before.data,
          },
          after: toPublicTask(written.after),
        };
      }
      case "drop": {
        const done = await dropTask(adapter, task, {
          spawn: true,
          taken,
          at: when,
        });
        return {
          before: { ...toPublicTask(done.before), data: done.before.data },
          after: toPublicTask(done.after),
          successor: done.successor ? toPublicTask(done.successor) : undefined,
        };
      }
      case "done": {
        const done = await completeTask(adapter, task, {
          spawn: true,
          taken,
          at: when,
        });
        return {
          before: { ...toPublicTask(done.before), data: done.before.data },
          after: toPublicTask(done.after),
          successor: done.successor ? toPublicTask(done.successor) : undefined,
        };
      }
    }
  } catch (error) {
    if (error instanceof SuccessorKeptError) {
      throw publicKeptError(error);
    }
    throw error;
  }
}

export function createVaultTaskStore(
  adapter: VaultReader,
  root: string | null = null,
): TaskStore {
  const { records, idByUri, deleted } = directoryFor(adapter);

  const remember = (id: string, record: VaultRecord): void => {
    const old = records.get(id);
    if (old != null && old.uri !== record.uri) {
      idByUri.delete(old.uri);
    }
    records.set(id, record);
    idByUri.set(record.uri, id);
  };

  const adopt = (stored: StoredTask): StoredTask => {
    const existing = idByUri.get(stored.uri);
    const id =
      existing != null && records.has(existing) ? existing : stored.id;
    remember(id, {
      uri: stored.uri,
      fileName: stored.fileName,
      folder: stored.folder,
    });
    return id === stored.id ? stored : { ...stored, id };
  };

  const forget = (id: string): void => {
    const record = records.get(id);
    if (record == null) {
      return;
    }
    records.delete(id);
    if (idByUri.get(record.uri) === id) {
      idByUri.delete(record.uri);
    }
  };

  const recordFor = async (
    id: string,
    reader: VaultReader,
  ): Promise<VaultRecord> => {
    const found = records.get(id);
    if (found != null) {
      return found;
    }
    const parent = reader.parentOf(id);
    const entries = await reader.list(parent);
    const entry = entries.find((candidate) => candidate.uri === id);
    if (entry == null) {
      throw new Error("the note is gone");
    }
    const record: VaultRecord = { uri: id, fileName: entry.name };
    remember(id, record);
    return record;
  };

  const readStored = async (
    id: string,
    reader: VaultReader,
  ): Promise<StoredTask> => {
    const record = await recordFor(id, reader);
    const text = await reader.read(record.uri);
    const task = taskFromText(
      {
        id,
        uri: record.uri,
        fileName: record.fileName,
        name: record.fileName.replace(/\.md$/, ""),
        ...(record.folder == null ? {} : { folder: record.folder }),
      },
      text,
    );
    if (task?.data == null) {
      throw new Error(`${record.fileName} has no readable frontmatter`);
    }
    return { ...task, data: task.data };
  };

  const writeDraft = async (
    writer: VaultWriter,
    id: string,
    draft: ReturnType<typeof occurrenceDraft>,
  ): Promise<TaskItem> => {
    if (root == null) {
      throw new Error("connect a vault folder first");
    }
    const folder = await captureFolder(writer, root);
    const created = await createNote(
      writer,
      folder,
      draft.fileName,
      draft.content,
      draft.name,
    );
    const made = taskFromText(
      { id, uri: created.uri, fileName: created.fileName, name: draft.name },
      created.text,
    );
    if (made == null) {
      throw new Error("the captured note did not read as work");
    }
    remember(id, { uri: made.uri, fileName: made.fileName });
    return toPublicTask(made);
  };

  const reopen = async (
    writer: VaultWriter,
    before: StoredTask & { data: WorkData },
    rows: readonly TaskItem[],
    at: Date,
  ): Promise<Toggled> => {
    const written = await patchTaskNote(writer, before, {
      completed: null,
      status: statusFor(before, "open"),
    });
    const after = written.after;
    const due = nextDue(before, at);
    if (due == null) {
      return { before: toPublicTask(written.before), after: toPublicTask(after) };
    }
    const link = `[[${before.fileName.replace(/\.md$/, "")}]]`;
    const spawnRow = rows.find(
      (row) =>
        row.data?.["recurrence previous"] === link && records.has(row.id),
    );
    if (spawnRow == null) {
      return { before: toPublicTask(written.before), after: toPublicTask(after) };
    }
    const record = records.get(spawnRow.id);
    if (record == null) {
      return { before: toPublicTask(written.before), after: toPublicTask(after) };
    }
    try {
      const fresh = taskFromText(
        {
          id: spawnRow.id,
          uri: record.uri,
          fileName: record.fileName,
          name: record.fileName.replace(/\.md$/, ""),
        },
        await writer.read(record.uri),
      );
      if (fresh == null || !isUntouchedSpawn(fresh, spawnInput(before, due, at))) {
        return {
          before: toPublicTask(written.before),
          after: toPublicTask(after),
          notice: "the next occurrence was edited, so both notes stay",
        };
      }
      await writer.remove(record.uri);
      forget(spawnRow.id);
      return {
        before: toPublicTask(written.before),
        after: toPublicTask(after),
        removed: spawnRow,
      };
    } catch (error) {
      return {
        before: toPublicTask(written.before),
        after: toPublicTask(after),
        notice: `the next occurrence could not be taken back: ${messageOf(error)}`,
      };
    }
  };

  return {
    backing: "vault",

    async load(signal?: AbortSignal): Promise<TaskSnapshot> {
      if (root == null) {
        return { tasksDir: null, tasks: [], lists: [], broken: [] };
      }
      const previous = new Map<string, string>();
      for (const [id, record] of records) {
        previous.set(record.uri, id);
      }
      const loaded = await loadVault(adapter, root);
      if (signal?.aborted) {
        throw signal.reason;
      }
      records.clear();
      idByUri.clear();
      const tasks = loaded.tasks.map((stored) => {
        const id = previous.get(stored.uri) ?? stored.id;
        const withId = id === stored.id ? stored : { ...stored, id };
        remember(id, {
          uri: withId.uri,
          fileName: withId.fileName,
          folder: withId.folder,
        });
        return toPublicTask(withId);
      });
      return {
        tasksDir: loaded.tasksDir,
        tasks,
        lists: loaded.lists,
        broken: loaded.broken,
      };
    },

    tick(id: string, input: TickInput): Promise<Toggled> {
      const label = input.to === "open" ? "untick" : "tick";
      return runInLane(label, adapter, async (writer) => {
        const before = await readStored(id, writer);
        if (
          before.data != null &&
          taskIsDone(before.data) === (input.to === "done")
        ) {
          return { before: toPublicTask(before), after: toPublicTask(before) };
        }
        if (input.to === "open") {
          return reopen(writer, before as StoredTask & { data: WorkData }, input.rows ?? [], input.at);
        }
        const taken = new Set(
          [...records.values()].map((record) => record.fileName),
        );
        let done;
        try {
          done = await completeTask(
            writer,
            before as StoredTask & { data: WorkData },
            {
              spawn: input.spawn,
              successorId: input.successorId,
              taken,
              at: input.at,
            },
          );
        } catch (error) {
          if (error instanceof SuccessorKeptError) {
            const kept = adopt(error.successor as StoredTask);
            throw new SuccessorKeptError(
              error,
              error,
              toPublicTask(kept),
              error.message,
            );
          }
          throw error;
        }
        const after = adopt(done.after);
        const successor = done.successor ? adopt(done.successor) : undefined;
        return {
          before: toPublicTask(done.before),
          after: toPublicTask(after),
          ...(successor == null ? {} : { successor: toPublicTask(successor) }),
        };
      });
    },

    patch(id: string, patch: WorkPatch): Promise<Written> {
      return runInLane("change", adapter, async (writer) => {
        const before = await readStored(id, writer);
        const written = await patchTaskNote(writer, before, patch);
        return {
          before: toPublicTask(written.before),
          after: toPublicTask(written.after),
        };
      });
    },

    reorder(changes: { id: string; order: number }[]): Promise<Moved[]> {
      return runInLane("reorder", adapter, async (writer) => {
        const done: {
          id: string;
          before: StoredTask;
          after: StoredTask;
        }[] = [];
        try {
          for (const { id, order } of changes) {
            const before = await readStored(id, writer);
            const written = await patchTaskNote(writer, before, { order });
            done.push({ id, before: written.before, after: written.after });
          }
        } catch (error) {
          for (const { after, before } of [...done].reverse()) {
            try {
              await patchTaskNote(writer, after, {
                order: before.data?.order ?? null,
              });
            } catch {}
          }
          throw error;
        }
        return done.map(({ id, before, after }) => ({
          id,
          before: toPublicTask(before),
          after: toPublicTask(after),
        }));
      });
    },

    create(id: string, draft: NoteDraft): Promise<TaskItem> {
      return runInLane("capture", adapter, (writer) =>
        writeDraft(writer, id, draft),
      );
    },

    placeOccurrence(
      id: string,
      evergreenId: string,
      due: string,
      created: string,
    ): Promise<TaskItem> {
      return runInLane("add", adapter, async (writer) => {
        const evergreen = await readStored(evergreenId, writer);
        if (root == null) {
          throw new Error("connect a vault folder first");
        }
        const folder = await captureFolder(writer, root);
        const entries = await writer.list(folder);
        const taken = new Set([
          ...records.values().map((record) => record.fileName),
          ...entries.map((entry) => entry.name),
        ]);
        const draft = occurrenceDraft(evergreen, due, taken, created);
        return writeDraft(writer, id, draft);
      });
    },

    saveEdit(id: string, edit: TaskEdit, rev: string): Promise<Written> {
      return runInLane("edit", adapter, async (writer) => {
        const before = await readStored(id, writer);
        if (before.rev !== rev) {
          throw new NoteChangedError(before.uri);
        }
        const after = await saveTaskEdit(writer, before, edit, before.text);
        remember(id, {
          uri: after.uri,
          fileName: after.fileName,
          folder: after.folder,
        });
        return { before: toPublicTask(before), after: toPublicTask(after) };
      });
    },

    remove(id: string): Promise<DeletedTask> {
      return runInLane("delete", adapter, async (writer) => {
        const record = await recordFor(id, writer);
        const text = await writer.read(record.uri);
        await writer.remove(record.uri);
        const stored = await recordStoredFromText(id, record, text);
        deleted.set(id, { record, text });
        forget(id);
        return { row: toPublicTask(stored), text };
      });
    },

    restore(task: DeletedTask): Promise<TaskItem> {
      return runInLane("restore", adapter, async (writer) => {
        const kept = deleted.get(task.row.id);
        if (kept == null) {
          throw new Error("the deleted note is gone");
        }
        const made = await createNote(
          writer,
          writer.parentOf(kept.record.uri),
          kept.record.fileName,
          kept.text,
          undefined,
        );
        const stored = taskFromText(
          {
            id: task.row.id,
            uri: made.uri,
            fileName: made.fileName,
            name: made.fileName.replace(/\.md$/, ""),
            ...(kept.record.folder == null
              ? {}
              : { folder: kept.record.folder }),
          },
          kept.text,
        );
        if (stored == null) {
          throw new Error("the restored note did not read as work");
        }
        remember(task.row.id, {
          uri: made.uri,
          fileName: made.fileName,
          folder: kept.record.folder,
        });
        deleted.delete(task.row.id);
        return toPublicTask(stored);
      });
    },

    clearCompleted(tasks: TaskItem[]): Promise<Cleared> {
      return runInLane("clear completed", adapter, async (writer) => {
        const removed: TaskItem[] = [];
        const kept: { task: TaskItem; message: string }[] = [];
        let deleteAttempts = 0;
        for (const task of tasks) {
          const record = records.get(task.id);
          if (record == null) {
            kept.push({ task, message: "its note is missing or unreadable" });
            continue;
          }
          let text: string;
          try {
            text = await writer.read(record.uri);
          } catch {
            kept.push({ task, message: "its note is missing or unreadable" });
            continue;
          }
          const fresh = taskFromText(
            {
              id: task.id,
              uri: record.uri,
              fileName: record.fileName,
              name: record.fileName.replace(/\.md$/, ""),
            },
            text,
          );
          if (fresh?.data?.completed == null) {
            kept.push({
              task,
              message:
                fresh == null
                  ? "its frontmatter no longer reads"
                  : "it was reopened",
            });
            continue;
          }
          deleteAttempts += 1;
          try {
            await writer.remove(record.uri);
            removed.push(task);
            forget(task.id);
          } catch (error) {
            kept.push({ task, message: messageOf(error) });
          }
        }
        if (kept.length > 0 && removed.length === 0 && deleteAttempts > 0) {
          throw new Error(
            stayed(kept.length, tasks.length, kept[0].message),
          );
        }
        return {
          removed,
          kept: kept.map(({ task }) => task),
          notice:
            kept.length === 0
              ? undefined
              : stayed(kept.length, tasks.length, kept[0].message),
        };
      });
    },

    press(press: Press): Promise<Applied | null> {
      return runInLane(
        `press ${press.action.kind}`,
        adapter,
        (writer) => applyPress(writer, press),
        { defersTaskRead: true },
      );
    },
  };
}

function stayed(count: number, total: number, message: string): string {
  return `${count} of ${total} completed tasks stayed: ${message}`;
}

async function recordStoredFromText(
  id: string,
  record: VaultRecord,
  text: string,
): Promise<StoredTask> {
  const stored = taskFromText(
    {
      id,
      uri: record.uri,
      fileName: record.fileName,
      name: record.fileName.replace(/\.md$/, ""),
      ...(record.folder == null ? {} : { folder: record.folder }),
    },
    text,
  );
  if (stored == null) {
    throw new Error(`${record.fileName} has no readable frontmatter`);
  }
  return stored;
}
