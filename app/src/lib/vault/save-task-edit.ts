import type { VaultWriter } from "@/lib/vault/adapter";
import { NoteChangedError, keepTypedName, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { replaceBody, setBlockList, updateProperty } from "@/lib/vault/frontmatter";
import { monthEndRule } from "@/lib/recurrence";
import {
  changedFields,
  draftOf,
  isEmptyEdit,
  pickFields,
  seenIn,
  type SeenTask,
} from "@/lib/task-edit";
import { renameNote } from "@/lib/vault/rename";
import { safeFileName } from "@/lib/vault/file-name";
import { healDeedKind, parseWorkNote } from "@/lib/work-note";
import { nowStamp } from "@/utils/dates";
import type { TaskEdit, TaskItem, WorkData } from "@/types/task";

const SAVE_TRIES = 3;

const NOT_ON_AN_EVERGREEN = {
  status: null,
  due: null,
  recurrence: null,
  reminders: [],
  list: null,
  alertWeight: "quiet",
} satisfies Partial<TaskEdit>;

export class FieldsChangedError extends NoteChangedError {
  readonly found: Partial<SeenTask>;

  constructor(uri: string, found: Partial<SeenTask>) {
    super(uri);
    this.name = "FieldsChangedError";
    this.found = found;
  }
}

function dayOf(due: string | null): string | null {
  return due == null || due === "" ? null : due.slice(0, 10);
}

function rowFrom(item: TaskItem, uri: string, fileName: string, text: string): TaskItem {
  const { data, body, warnings } = parseWorkNote(fileName, text);
  return {
    id: item.id,
    uri,
    fileName,
    name: data?.title ?? fileName.replace(/\.md$/, ""),
    text,
    data,
    body,
    ...(item.folder == null ? {} : { folder: item.folder }),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

function fitsKind(kind: TaskEdit["kind"], typed: Partial<TaskEdit>): boolean {
  if (kind === "[[series]]") {
    const kept = { ...NOT_ON_AN_EVERGREEN, ...typed };
    return isEmptyEdit(changedFields(NOT_ON_AN_EVERGREEN, kept));
  }
  if (kind === "[[quests]]" && typed.due === null) {
    return false;
  }
  return kind === "[[deeds]]" || typed.status == null;
}

function fieldsToSave(edit: TaskEdit, opened: TaskEdit, now: TaskEdit): Partial<TaskEdit> {
  const typed = changedFields(edit, opened);
  if (typed.kind === "[[quests]]" && edit.due == null) {
    return pickFields(typed, (field) => field !== "kind");
  }
  if (typed.kind == null && fitsKind(now.kind, typed)) {
    return typed;
  }
  const { kind } = edit;
  switch (kind) {
    case "[[series]]":
      return { ...typed, kind, ...NOT_ON_AN_EVERGREEN };
    case "[[deeds]]":
      return { ...typed, kind, status: edit.status ?? "[[backlog]]" };
    case "[[quests]]":
      return { ...typed, kind, status: null, ...(now.due == null ? { due: edit.due } : {}) };
    default:
      return { ...typed, kind, status: null };
  }
}

function repeatFor(changes: Partial<TaskEdit>, opened: TaskEdit, now: TaskEdit): string | null {
  const due = changes.due === undefined ? now.due : changes.due;
  const typed = changes.recurrence !== undefined;
  const rule = typed ? (changes.recurrence ?? null) : now.recurrence;
  const madeFor = typed ? opened.due : now.due;
  return rule == null || due == null
    ? rule
    : monthEndRule(rule, due, dayOf(due) !== dayOf(madeFor));
}

function withChanges(
  text: string,
  data: WorkData,
  changes: Partial<TaskEdit>,
  opened: TaskEdit,
  now: TaskEdit,
): string {
  const { due, recurrence, kind, status, alertWeight, reminders, list, body } = changes;
  let next = text;
  const set = (key: string, value: string | null) => {
    next = updateProperty(next, key, value);
  };
  if (due !== undefined) {
    set("due", due);
  }
  if (due !== undefined || recurrence !== undefined) {
    const repeat = repeatFor(changes, opened, now);
    if (repeat !== now.recurrence) {
      set("recurrence", repeat);
    }
  }
  if (kind != null) {
    set("kind", kind);
    if (kind === "[[series]]") {
      set("makes", "[[tasks]]");
    } else if (now.kind === "[[series]]") {
      set("makes", null);
    }
  }
  if (status !== undefined) {
    set("status", status);
    if (status === "[[done]]" && data.completed == null) {
      set("completed", nowStamp());
    } else if (status != null && status !== "[[done]]" && data.completed != null) {
      set("completed", null);
    }
  }
  if (alertWeight !== undefined) {
    set("alert weight", alertWeight === "harsh" ? "harsh" : null);
  }
  if (reminders !== undefined) {
    next = setBlockList(next, "reminders", reminders);
  }
  if (list !== undefined) {
    set("lists", null);
    set("list", list == null || list === "" ? null : `[[${list}]]`);
  }
  return body === undefined ? next : replaceBody(next, body);
}

async function write(
  adapter: VaultWriter,
  note: TaskItem,
  disk: string,
  text: string,
  name: string | undefined,
  keepsFileName: (note: TaskItem) => Promise<boolean>,
): Promise<{ uri: string; fileName: string; text: string }> {
  const { uri, fileName } = note;
  const titled = note.data?.title != null;
  const requested = name === undefined ? fileName : `${safeFileName(name)}.md`;
  const wantsFile = name !== undefined && !titled && requested !== fileName;
  if (wantsFile && !(await keepsFileName(note))) {
    return renameNote(adapter, uri, requested, text, disk, name);
  }
  const named =
    name === undefined
      ? text
      : titled
        ? updateProperty(text, "title", name)
        : keepTypedName(text, fileName, name);
  if (named !== disk) {
    await writeNoteIfUnchanged(adapter, uri, disk, named);
  }
  return { uri, fileName, text: named };
}

export async function saveTaskEdit(
  adapter: VaultWriter,
  item: TaskItem,
  edit: TaskEdit,
  base: TaskItem = item,
  expected: Partial<SeenTask> = {},
  keepsFileName: (note: TaskItem) => Promise<boolean> = async () => false,
): Promise<TaskItem> {
  const opened = draftOf(base);
  const from = { ...seenIn(base), ...expected };
  for (let attempt = 1; ; attempt += 1) {
    const disk = await adapter.read(item.uri);
    const note = rowFrom(item, item.uri, item.fileName, healDeedKind(disk));
    if (note.data == null) {
      throw new Error(`${item.fileName} has no readable frontmatter`);
    }
    const now = draftOf(note);
    const changes = changedFields(fieldsToSave(edit, opened, now), now);
    const moved = changedFields(seenIn(note), from);
    const found = pickFields(moved, (field) => field === "end" || field in changes);
    if (!isEmptyEdit(changes) && !isEmptyEdit(found)) {
      throw new FieldsChangedError(item.uri, found);
    }
    const text = withChanges(note.text, note.data, changes, opened, now);
    try {
      const written = await write(adapter, note, disk, text, changes.name, keepsFileName);
      return rowFrom(item, written.uri, written.fileName, written.text);
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === SAVE_TRIES) {
        throw error;
      }
    }
  }
}
