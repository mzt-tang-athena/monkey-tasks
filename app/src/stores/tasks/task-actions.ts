import { monthEndRule } from "@/lib/recurrence";
import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { setBlockList, updateProperty } from "@/lib/vault/frontmatter";
import { NoteChangedError, createNote, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { tickPauseMs } from "@/lib/vault/test-hooks";
import { nowStamp } from "@/utils/dates";
import { kindOf, rulesOf } from "@/lib/work-rules";
import { healDeedKind } from "@/lib/work-note";
import type { TaskItem, WorkData, WorkPatch } from "@/types/task";
import { applyPatchText } from "./patch";
import { spawnContent, spawnFileName, type SpawnInput } from "./spawn";
import {
  nextDue,
  spawnFields,
  statusFor,
  taskIsDropped,
  tickedDue,
} from "./task-domain";
import { taskFromText, type StoredTask } from "./task-notes";

export { nextDue, statusFor, taskIsDropped, tickedDue };

export type ReadTask = StoredTask & { data: WorkData };

export type PatchedTask = { before: ReadTask; after: StoredTask };

export const PATCH_TRIES = 3;

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function taskIn(base: StoredTask, text: string): ReadTask {
  const fresh = taskFromText(base, text);
  if (fresh?.data == null) {
    throw new Error(`${base.fileName} has no readable frontmatter`);
  }
  return { ...fresh, data: fresh.data };
}

export async function patchTaskText(
  adapter: VaultWriter,
  base: StoredTask,
  change: (task: ReadTask) => string | null,
): Promise<PatchedTask> {
  for (let attempt = 1; attempt <= PATCH_TRIES; attempt += 1) {
    const before = taskIn(base, await adapter.read(base.uri));
    const next = change(before);
    if (next == null || next === before.text) {
      return { before, after: before };
    }
    try {
      await writeNoteIfUnchanged(adapter, base.uri, before.text, next);
      return {
        before,
        after: taskFromText(before, next) ?? { ...before, text: next },
      };
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === PATCH_TRIES) {
        throw error;
      }
    }
  }
  throw new Error("the patch made no attempt");
}

export async function patchTaskNote(
  adapter: VaultWriter,
  base: StoredTask,
  patch: WorkPatch,
): Promise<PatchedTask> {
  for (let attempt = 1; attempt <= PATCH_TRIES; attempt += 1) {
    const text = await adapter.read(base.uri);
    const next = applyPatchText(text, patch);
    if (next === text) {
      const task = taskIn(base, text);
      return { before: task, after: task };
    }
    try {
      await writeNoteIfUnchanged(adapter, base.uri, text, next);
      return { before: taskIn(base, text), after: taskIn(base, next) };
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === PATCH_TRIES) {
        throw error;
      }
    }
  }
  throw new Error("the patch made no attempt");
}

export class SuccessorKeptError extends Error {
  readonly successor: TaskItem;

  constructor(
    cause: unknown,
    removal: unknown,
    successor: TaskItem,
    message?: string,
  ) {
    super(
      message ??
        `${messageOf(cause)}. The next occurrence could not be taken back: ${messageOf(removal)}`,
    );
    this.name = "SuccessorKeptError";
    this.successor = successor;
  }
}

export function spawnInput(
  task: StoredTask,
  due: string,
  now: Date = new Date(),
): SpawnInput {
  return {
    ...spawnFields(task, due, now),
    previous: task.fileName.replace(/\.md$/, ""),
  };
}

export type Completion = {
  before: ReadTask;
  after: StoredTask;
  /** The next occurrence this tick made. */
  successor?: StoredTask;
};

export type CompleteOptions = {
  /** Make the next occurrence of a recurring task. */
  spawn: boolean;
  /** The next note's row id; its uri when absent. */
  successorId?: string;
  /** File names already in the task's folder. */
  taken: ReadonlySet<string>;
  /** The moment the tick counts from. Defaults to now. */
  at?: Date;
};

export function completeTask(
  adapter: VaultWriter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  const at = options.at ?? new Date();
  const moved =
    kindOf(before) === "quests" ? { due: tickedDue(before, at) } : {};
  return settleTask(
    adapter,
    before,
    { completed: nowStamp(), status: statusFor(before, "done"), ...moved },
    options,
    at,
  );
}

export function dropTask(
  adapter: VaultWriter,
  before: ReadTask,
  options: CompleteOptions,
): Promise<Completion> {
  const patch: WorkPatch =
    rulesOf(before)?.ends === "status"
      ? { status: "[[dropped]]" }
      : { kind: "[[deeds]]", status: "[[dropped]]" };
  return settleTask(adapter, before, patch, options, options.at ?? new Date());
}

/** The counter a next note's file name holds, or null for another name. */
function counterOf(name: string, stem: string): number | null {
  if (name === `${stem}.md`) {
    return 1;
  }
  if (!name.startsWith(`${stem} `)) {
    return null;
  }
  const match = /^(\d+)\.md$/.exec(name.slice(stem.length + 1));
  if (match == null) {
    return null;
  }
  const counter = Number(match[1]);
  return counter >= 2 ? counter : null;
}

async function findNextNote(
  adapter: VaultReader,
  task: StoredTask,
  input: SpawnInput,
): Promise<{ found: StoredTask | null; names: ReadonlySet<string> }> {
  const first = spawnFileName(input.title, input.due, new Set());
  const stem = first.slice(0, -".md".length);
  const folder = adapter.parentOf(task.uri);
  const entries = await adapter.list(folder);
  const names = new Set(entries.map((entry) => entry.name));
  const candidates = entries
    .flatMap((entry) => {
      const counter = entry.isFolder ? null : counterOf(entry.name, stem);
      return counter == null ? [] : [{ entry, counter }];
    })
    .sort((a, b) => a.counter - b.counter)
    .map(({ entry }) => entry);
  const link = `[[${task.fileName.replace(/\.md$/, "")}]]`;
  for (const entry of candidates) {
    let text: string;
    try {
      text = await adapter.read(entry.uri);
    } catch (error) {
      if ((await adapter.list(folder)).some((it) => it.name === entry.name)) {
        throw error;
      }
      continue;
    }
    const found = taskFromText(
      { id: entry.uri, uri: entry.uri, fileName: entry.name, name: stem },
      text,
    );
    if (found?.data?.["recurrence previous"] === link) {
      return { found, names };
    }
  }
  return { found: null, names };
}

export async function findSuccessor(
  adapter: VaultReader,
  task: StoredTask,
  at: Date,
): Promise<StoredTask | null> {
  const due = nextDue(task, at);
  if (due == null) {
    return null;
  }
  const { found } = await findNextNote(adapter, task, spawnInput(task, due, at));
  return found;
}

async function holdBeforeCompletion(): Promise<void> {
  const ms = tickPauseMs();
  if (ms > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}

async function settleTask(
  adapter: VaultWriter,
  before: ReadTask,
  patch: WorkPatch,
  options: CompleteOptions,
  at: Date,
): Promise<Completion> {
  const due = options.spawn ? nextDue(before, at) : null;
  if (due == null) {
    const written = await patchTaskNote(adapter, before, patch);
    return { before: written.before, after: written.after };
  }
  const input = spawnInput(before, due, at);
  const { found, names } = await findNextNote(adapter, before, input);
  if (found != null) {
    const written = await patchTaskNote(adapter, before, patch);
    return { before: written.before, after: written.after, successor: found };
  }
  const taken = new Set([...options.taken, ...names]);
  const created = await createNote(
    adapter,
    adapter.parentOf(before.uri),
    spawnFileName(input.title, due, taken),
    spawnContent(input, nowStamp()),
    input.title,
  );
  const successor = taskFromText(
    {
      id: options.successorId ?? created.uri,
      uri: created.uri,
      fileName: created.fileName,
      name: input.title,
    },
    created.text,
  );
  if (successor == null) {
    throw new Error("the next occurrence did not read as a task");
  }
  await holdBeforeCompletion();
  try {
    const written = await patchTaskNote(adapter, before, patch);
    return { before: written.before, after: written.after, successor };
  } catch (error) {
    try {
      await adapter.remove(created.uri);
    } catch (removal) {
      throw new SuccessorKeptError(error, removal, successor);
    }
    throw error;
  }
}

export type Rescheduled = { before: ReadTask; after: StoredTask };

export function rescheduleTask(
  adapter: VaultWriter,
  before: ReadTask,
  target: string,
): Promise<Rescheduled> {
  return patchTaskText(adapter, before, (task) => {
    let text = updateProperty(task.text, "due", target);
    const { recurrence, due } = task.data;
    if (recurrence != null) {
      const moved = due?.slice(0, 10) !== target.slice(0, 10);
      text = updateProperty(
        text,
        "recurrence",
        monthEndRule(recurrence, target, moved),
      );
    }
    text = setBlockList(text, "reminders", [target]);
    return healDeedKind(text);
  });
}

// Keep these imports used through the shared domain module.
export type { TaskItem };
