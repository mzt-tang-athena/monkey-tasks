import type { VaultWriter } from "@/lib/vault/adapter";
import { NoteChangedError, keepTypedName, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { replaceBody, setBlockList, updateProperty } from "@/lib/vault/frontmatter";
import { monthEndRule } from "@/lib/recurrence";
import {
  NOT_ON_AN_EVERGREEN,
  changedFields,
  draftOf,
  fitsKind,
  isEmptyEdit,
  keptEdit,
  overReferenceText,
  pickFields,
  seenIn,
  type EditField,
  type SeenTask,
} from "@/lib/task-edit";
import { renameNote } from "@/lib/vault/rename";
import { safeFileName } from "@/lib/vault/file-name";
import { healDeedKind, parseWorkNote } from "@/lib/work-note";
import { endOf } from "@/lib/work-rules";
import { nowStamp } from "@/utils/dates";
import type { TaskEdit, TaskItem, WorkData } from "@/types/task";

const SAVE_TRIES = 3;

export class FieldsChangedError extends NoteChangedError {
  readonly found: Partial<SeenTask>;
  readonly note: TaskItem;

  constructor(note: TaskItem, found: Partial<SeenTask>) {
    super(note.uri);
    this.name = "FieldsChangedError";
    this.found = found;
    this.note = note;
  }
}

export type Shown = { note: TaskItem; found: Partial<SeenTask> };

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
      return { ...typed, kind, status: edit.status ?? now.status ?? "[[backlog]]" };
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

type Answer = { edit: TaskEdit; base: TaskItem; taken: readonly EditField[] };
type Edited = { fileName: string; text: string; name: string };

function withEdit(note: TaskItem, { edit, base, taken }: Answer): Edited {
  if (note.data == null) {
    throw new Error(`${note.fileName} has no readable frontmatter`);
  }
  const [opened, now] = [draftOf(base), draftOf(note)];
  const kept = keptEdit(overReferenceText(edit, base, now), base, now, taken);
  const changes = changedFields(fieldsToSave(kept, opened, now), now);
  const { name } = changes;
  const text = withChanges(note.text, note.data, changes, opened, now);
  if (name === undefined || note.data.title != null) {
    const named = name === undefined ? text : updateProperty(text, "title", name);
    return { fileName: note.fileName, text: named, name: now.name };
  }
  const fileName = `${safeFileName(name)}.md`;
  return { fileName, text: keepTypedName(text, fileName, name), name };
}

function edited(note: TaskItem, answer: Answer): Edited {
  const after = withEdit(note, answer);
  const end = endOf(note);
  const closedMeanwhile = endOf(answer.base) === "open" && end !== "open";
  return closedMeanwhile && endOf(rowFrom(note, note.uri, after.fileName, after.text)) !== end
    ? withEdit(note, { ...answer, taken: [...answer.taken, "kind", "status"] })
    : after;
}

export function taskAfter(note: TaskItem, answer: Answer): SeenTask {
  const { fileName, text } = edited(note, answer);
  return seenIn(rowFrom(note, note.uri, fileName, text));
}

function askedAgain(
  now: Partial<SeenTask>,
  wanted: Partial<TaskEdit>,
  { found }: Shown,
): Partial<SeenTask> {
  const still = pickFields(now, (field) => field in found);
  return isEmptyEdit(still) ? pickFields(now, (field) => field in wanted) : still;
}

async function write(
  adapter: VaultWriter,
  { uri, fileName }: TaskItem,
  disk: string,
  after: Edited,
): Promise<{ uri: string; fileName: string; text: string }> {
  const { text } = after;
  if (after.fileName !== fileName) {
    return renameNote(adapter, uri, after.fileName, text, disk, after.name);
  }
  if (text !== disk) {
    await writeNoteIfUnchanged(adapter, uri, disk, text);
  }
  return { uri, fileName, text };
}

export async function saveTaskEdit(
  adapter: VaultWriter,
  item: TaskItem,
  edit: TaskEdit,
  base: TaskItem = item,
  expected: Partial<SeenTask> = {},
  taken: readonly EditField[] = [],
  shown?: Shown,
): Promise<TaskItem> {
  const opened = draftOf(base);
  const from = { ...seenIn(base), ...expected };
  for (let attempt = 1; ; attempt += 1) {
    const disk = await adapter.read(item.uri);
    const note = rowFrom(item, item.uri, item.fileName, healDeedKind(disk));
    const after = edited(note, { edit, base, taken });
    const now = seenIn(note);
    const own = overReferenceText(edit, base, now);
    const wanted = changedFields(fieldsToSave(own, opened, now), now);
    const isAsked = (field: keyof SeenTask) => field === "end" || field in wanted;
    const clash = pickFields(changedFields(now, from), isAsked);
    const found =
      shown == null || !isEmptyEdit(clash) || isEmptyEdit(changedFields(now, seenIn(shown.note)))
        ? clash
        : askedAgain(pickFields(now, isAsked), wanted, shown);
    if (!isEmptyEdit(wanted) && !isEmptyEdit(found)) {
      throw new FieldsChangedError(note, found);
    }
    try {
      const written = await write(adapter, note, disk, after);
      return rowFrom(item, written.uri, written.fileName, written.text);
    } catch (error) {
      if (!(error instanceof NoteChangedError) || attempt === SAVE_TRIES) {
        throw error;
      }
    }
  }
}
