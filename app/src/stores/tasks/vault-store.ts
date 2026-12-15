import { taskIsDone } from "@monkey-tasks/schemas";
import type { Press } from "@/lib/alerts/press-file";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { runInLane } from "@/lib/vault/lane";
import { NoteChangedError, createNote } from "@/lib/vault/notes";
import { saveTaskEdit } from "@/lib/vault/save-task-edit";
import type { TaskEdit, TaskItem, WorkData, WorkPatch } from "@/types/task";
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
import { taskRevision } from "./revision";
import { taskFromText, toPublicTask, type StoredTask } from "./task-notes";
import { nextDue, statusFor, taskIsDropped as isDropped } from "./task-domain";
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

/** What a deleted note needs to come back: where it sat, and its bytes. */
type VaultSnapshot = { folder: string; fileName: string; text: string };

function isVaultSnapshot(value: unknown): value is VaultSnapshot {
  if (value == null || typeof value !== "object") {
    return false;
  }
  const entry = value as Partial<VaultSnapshot>;
  return (
    typeof entry.folder === "string" &&
    typeof entry.fileName === "string" &&
    typeof entry.text === "string"
  );
}

/** What the store keeps about a note it has seen, keyed by its uri. */
type Known = { fileName: string; previous: string | null };

const stemOf = (fileName: string): string => fileName.replace(/\.md$/, "");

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
      name: stemOf(entry.name),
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

async function applyPress(
  adapter: VaultWriter,
  press: Press,
  observe: (...tasks: StoredTask[]) => void,
): Promise<Applied | null> {
  const { task, taken } = await readPressTask(adapter, press.taskId);
  if (holdsEndState(task, press)) {
    const found =
      press.action.kind === "reschedule"
        ? null
        : await findSuccessor(adapter, task, new Date(press.at));
    if (found != null) {
      observe(found);
    }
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
    case "drop":
    case "done": {
      const settle = press.action.kind === "drop" ? dropTask : completeTask;
      const done = await settle(adapter, task, {
        spawn: true,
        taken,
        at: when,
      });
      if (done.successor != null) {
        observe(done.successor);
      }
      return {
        before: { ...toPublicTask(done.before), data: done.before.data },
        after: toPublicTask(done.after),
        successor: done.successor ? toPublicTask(done.successor) : undefined,
      };
    }
  }
}

export function createVaultTaskStore(
  adapter: VaultReader,
  root: string | null = null,
): TaskStore {
  const known = new Map<string, Known>();

  const observe = (...tasks: StoredTask[]): void => {
    for (const task of tasks) {
      const previous = task.data?.["recurrence previous"];
      known.set(task.uri, {
        fileName: task.fileName,
        previous: typeof previous === "string" ? previous : null,
      });
    }
  };

  const fileNameOf = async (
    id: string,
    reader: VaultReader,
  ): Promise<string> => {
    const seen = known.get(id);
    if (seen != null) {
      return seen.fileName;
    }
    const entries = await reader.list(reader.parentOf(id));
    const entry = entries.find((candidate) => candidate.uri === id);
    if (entry == null) {
      throw new Error("the note is gone");
    }
    return entry.name;
  };

  const readStored = async (
    id: string,
    reader: VaultReader,
  ): Promise<StoredTask & { data: WorkData }> => {
    const fileName = await fileNameOf(id, reader);
    const task = taskFromText(
      { id, uri: id, fileName, name: stemOf(fileName) },
      await reader.read(id),
    );
    if (task?.data == null) {
      throw new Error(`${fileName} has no readable frontmatter`);
    }
    observe(task);
    return { ...task, data: task.data };
  };

  const writeDraft = async (
    writer: VaultWriter,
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
      {
        id: created.uri,
        uri: created.uri,
        fileName: created.fileName,
        name: draft.name,
      },
      created.text,
    );
    if (made == null) {
      throw new Error("the captured note did not read as work");
    }
    observe(made);
    return toPublicTask(made);
  };

  const reopen = async (
    writer: VaultWriter,
    before: StoredTask & { data: WorkData },
    at: Date,
  ): Promise<Toggled> => {
    const written = await patchTaskNote(writer, before, {
      completed: null,
      status: statusFor(before, "open"),
    });
    const plain: Toggled = {
      before: toPublicTask(written.before),
      after: toPublicTask(written.after),
    };
    const due = nextDue(before, at);
    if (due == null) {
      return plain;
    }
    const link = `[[${stemOf(before.fileName)}]]`;
    const spawnId = [...known].find(([, note]) => note.previous === link)?.[0];
    if (spawnId == null) {
      return plain;
    }
    try {
      const fileName = await fileNameOf(spawnId, writer);
      const fresh = taskFromText(
        { id: spawnId, uri: spawnId, fileName, name: stemOf(fileName) },
        await writer.read(spawnId),
      );
      if (
        fresh == null ||
        !isUntouchedSpawn(fresh, spawnInput(before, due, at))
      ) {
        return {
          ...plain,
          notice: "the next occurrence was edited, so both notes stay",
        };
      }
      await writer.remove(spawnId);
      known.delete(spawnId);
      return { ...plain, removed: toPublicTask(fresh) };
    } catch (error) {
      return {
        ...plain,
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
      const loaded = await loadVault(adapter, root);
      if (signal?.aborted) {
        throw signal.reason;
      }
      known.clear();
      observe(...loaded.tasks);
      return {
        tasksDir: loaded.tasksDir,
        tasks: loaded.tasks.map(toPublicTask),
        lists: loaded.lists,
        broken: loaded.broken,
      };
    },

    tick(id: string, input: TickInput): Promise<Toggled> {
      const label = input.to === "open" ? "untick" : "tick";
      return runInLane(label, adapter, async (writer) => {
        const before = await readStored(id, writer);
        if (taskIsDone(before.data) === (input.to === "done")) {
          return { before: toPublicTask(before), after: toPublicTask(before) };
        }
        if (input.to === "open") {
          return reopen(writer, before, input.at);
        }
        try {
          const done = await completeTask(writer, before, {
            spawn: input.spawn,
            taken: new Set([...known.values()].map((note) => note.fileName)),
            at: input.at,
          });
          observe(...(done.successor == null ? [] : [done.successor]));
          return {
            before: toPublicTask(done.before),
            after: toPublicTask(done.after),
            ...(done.successor == null
              ? {}
              : { successor: toPublicTask(done.successor) }),
          };
        } catch (error) {
          if (error instanceof SuccessorKeptError) {
            observe(error.stored);
            throw error;
          }
          throw error;
        }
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
        const done: { id: string; before: StoredTask; after: StoredTask }[] =
          [];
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

    create(draft: NoteDraft): Promise<TaskItem> {
      return runInLane("capture", adapter, (writer) =>
        writeDraft(writer, draft),
      );
    },

    placeOccurrence(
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
          ...[...known.values()].map((note) => note.fileName),
          ...entries.map((entry) => entry.name),
        ]);
        return writeDraft(
          writer,
          occurrenceDraft(evergreen, due, taken, created),
        );
      });
    },

    saveEdit(id: string, edit: TaskEdit, rev: string): Promise<Written> {
      return runInLane("edit", adapter, async (writer) => {
        const before = await readStored(id, writer);
        if (taskRevision(before.text) !== rev) {
          throw new NoteChangedError(before.uri);
        }
        const after = await saveTaskEdit(writer, before, edit, before.text);
        known.delete(before.uri);
        observe(after);
        return { before: toPublicTask(before), after: toPublicTask(after) };
      });
    },

    remove(id: string): Promise<DeletedTask> {
      return runInLane("delete", adapter, async (writer) => {
        const fileName = await fileNameOf(id, writer);
        const text = await writer.read(id);
        await writer.remove(id);
        known.delete(id);
        const stored = taskFromText(
          { id, uri: id, fileName, name: stemOf(fileName) },
          text,
        );
        if (stored == null) {
          throw new Error(`${fileName} has no readable frontmatter`);
        }
        const snapshot: VaultSnapshot = {
          folder: writer.parentOf(id),
          fileName,
          text,
        };
        return { row: toPublicTask(stored), snapshot };
      });
    },

    restore(deleted: DeletedTask): Promise<TaskItem> {
      return runInLane("restore", adapter, async (writer) => {
        const { snapshot } = deleted;
        if (!isVaultSnapshot(snapshot)) {
          throw new Error("the deleted note is gone");
        }
        const made = await createNote(
          writer,
          snapshot.folder,
          snapshot.fileName,
          snapshot.text,
          undefined,
        );
        const stored = taskFromText(
          {
            id: made.uri,
            uri: made.uri,
            fileName: made.fileName,
            name: stemOf(made.fileName),
          },
          snapshot.text,
        );
        if (stored == null) {
          throw new Error("the restored note did not read as work");
        }
        observe(stored);
        return toPublicTask(stored);
      });
    },

    clearCompleted(tasks: TaskItem[]): Promise<Cleared> {
      return runInLane("clear completed", adapter, async (writer) => {
        const removed: TaskItem[] = [];
        const kept: { task: TaskItem; message: string }[] = [];
        let deleteAttempts = 0;
        for (const task of tasks) {
          let fresh: StoredTask | null;
          try {
            const fileName = await fileNameOf(task.id, writer);
            fresh = taskFromText(
              {
                id: task.id,
                uri: task.id,
                fileName,
                name: stemOf(fileName),
              },
              await writer.read(task.id),
            );
          } catch {
            kept.push({ task, message: "its note is missing or unreadable" });
            continue;
          }
          if (fresh?.data?.completed == null) {
            kept.push({
              task,
              message:
                fresh?.data == null
                  ? "its frontmatter no longer reads"
                  : "it was reopened",
            });
            continue;
          }
          deleteAttempts += 1;
          try {
            await writer.remove(task.id);
            removed.push(task);
            known.delete(task.id);
          } catch (error) {
            kept.push({ task, message: messageOf(error) });
          }
        }
        if (kept.length > 0 && removed.length === 0 && deleteAttempts > 0) {
          throw new Error(stayed(kept.length, tasks.length, kept[0].message));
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
        (writer) => applyPress(writer, press, observe),
        { defersTaskRead: true },
      );
    },
  };
}

function stayed(count: number, total: number, message: string): string {
  return `${count} of ${total} completed tasks stayed: ${message}`;
}
