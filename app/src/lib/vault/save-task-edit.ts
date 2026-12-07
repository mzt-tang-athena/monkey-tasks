import type { VaultAdapter } from "@/lib/vault/adapter";
import { keepTypedName, writeNoteIfUnchanged } from "@/lib/vault/notes";
import {
  replaceBody,
  setBlockList,
  updateProperty,
} from "@/lib/vault/frontmatter";
import { monthEndRule } from "@/lib/recurrence";
import { renameNote } from "@/lib/vault/rename";
import { safeFileName } from "@/lib/vault/file-name";
import { healDeedKind, parseWorkNote } from "@/lib/work-note";
import { nowStamp } from "@/utils/dates";
import type { TaskEdit, TaskItem, WorkKindLink } from "@/types/task";

/** The day part of a stored due, or null with no due. */
function dayOf(due: string | null | undefined): string | null {
  return due == null || due === "" ? null : due.slice(0, 10);
}

/**
 * The rule the editor writes. A month-end task keeps a rule that fits
 * its due day (ADR 0042), so a new due day writes the rule again.
 */
function recurrenceToWrite(item: TaskItem, edit: TaskEdit): string | null {
  if (edit.recurrence == null || edit.due == null) {
    return edit.recurrence;
  }
  const moved = dayOf(edit.due) !== dayOf(item.data?.due);
  return monthEndRule(edit.recurrence, edit.due, moved);
}

/**
 * Write one editor submission to the note and return the row it
 * produces. Property edits are surgical, so unknown frontmatter
 * survives; only the body is replaced wholesale.
 */
export async function saveTaskEdit(
  adapter: VaultAdapter,
  item: TaskItem,
  edit: TaskEdit,
  expected: string = item.text,
): Promise<TaskItem> {
  // The draft was built from `expected`, so the property edits apply to
  // that text, not to whatever the store last read.
  let text = expected;
  // A quest needs a due date, an evergreen has none, and only a deed
  // carries a status. The picker opens the due picker before it writes
  // a quest with none, so this guard is the last line before a note
  // vault-check would refuse.
  const current = (item.data?.kind ?? null) as WorkKindLink | null;
  const requested = edit.kind ?? current;
  const target =
    requested === "[[quests]]" && edit.due == null ? current : requested;
  const evergreen = target === "[[series]]";
  text = updateProperty(text, "due", evergreen ? null : edit.due);
  text = updateProperty(
    text,
    "recurrence",
    evergreen ? null : recurrenceToWrite(item, edit),
  );
  if (target != null && target !== current) {
    text = updateProperty(text, "kind", target);
  }
  // An evergreen names what it makes. A note that leaves the kind
  // takes the line with it, since only a series has one.
  if (evergreen && current !== "[[series]]") {
    text = updateProperty(text, "makes", "[[tasks]]");
  } else if (!evergreen && current === "[[series]]") {
    text = updateProperty(text, "makes", null);
  }
  // A deed's status moves with `completed`, which is the one done flag:
  // setting Done writes a date, and leaving Done removes it. A task or
  // a quest ends with its tick, so it never writes a status. A deed
  // that arrives with none takes the lowest claim.
  const endsWithStatus = target === "[[deeds]]";
  const status = !endsWithStatus
    ? null
    : edit.status === undefined
      ? (item.data?.status ?? "[[backlog]]")
      : (edit.status ?? "[[backlog]]");
  text = updateProperty(text, "status", status);
  if (status === "[[done]]" && item.data?.completed == null) {
    text = updateProperty(text, "completed", nowStamp());
  } else if (
    status != null &&
    status !== "[[done]]" &&
    item.data?.completed != null
  ) {
    text = updateProperty(text, "completed", null);
  }
  // An unknown value reads as quiet, so an unchanged weight keeps its
  // line and its warning.
  const weight = item.data?.["alert weight"] ?? "quiet";
  if (edit.alertWeight !== weight) {
    text = updateProperty(
      text,
      "alert weight",
      edit.alertWeight === "harsh" ? "harsh" : null,
    );
  }
  text = setBlockList(text, "reminders", edit.reminders);
  // A note that still carries the old `lists` would promote its first
  // link on the next read and put the task back on its old tab, so a
  // save drops it before writing the one list.
  text = updateProperty(text, "lists", null);
  text = updateProperty(
    text,
    "list",
    edit.list == null || edit.list === "" ? null : `[[${edit.list}]]`,
  );
  text = replaceBody(text, edit.body);
  text = healDeedKind(text);

  // A titled note uses its file name as an address, so a rename edits
  // the title instead of creating a new file. An untitled note keeps
  // the old behaviour, where the name is the file name.
  const titled = item.data?.title != null;
  const requestedName = `${safeFileName(edit.name)}.md`;
  const renaming = !titled && requestedName !== item.fileName;
  let uri = item.uri;
  let fileName = item.fileName;
  let written: string;
  if (renaming) {
    // The provider may adjust the file name it was handed, so the row
    // reads the name the file really has.
    const renamed = await renameNote(
      adapter,
      item.uri,
      requestedName,
      text,
      expected,
      edit.name,
    );
    uri = renamed.uri;
    fileName = renamed.fileName;
    written = renamed.text;
  } else {
    // An untitled note with no rename can still need a title: the
    // cleaned name matches the file, but the typed name does not, as
    // with "Pay bill: water" in "Pay bill water.md".
    written = titled
      ? updateProperty(text, "title", edit.name)
      : keepTypedName(text, item.fileName, edit.name);
    await writeNoteIfUnchanged(adapter, item.uri, expected, written);
  }

  const note = parseWorkNote(fileName, written);
  return {
    // The row keeps its identity: a rename changes the uri, not which
    // row the list is showing.
    id: item.id,
    uri,
    fileName,
    name: edit.name,
    text: written,
    data: note.data,
    body: note.body,
    ...(item.folder == null ? {} : { folder: item.folder }),
    ...(note.warnings.length > 0 ? { warnings: note.warnings } : {}),
  };
}
