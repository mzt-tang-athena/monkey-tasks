import { monthEndRule } from "@/lib/recurrence";
import {
  replaceBody,
  setBlockList,
  updateProperty,
} from "@/lib/vault/frontmatter";
import { healDeedKind } from "@/lib/work-note";
import { nowStamp } from "@/utils/dates";
import type {
  TaskEdit,
  TaskFields,
  WorkData,
  WorkKindLink,
} from "@/types/task";

/** The day part of a stored due, or null with no due. */
function dayOf(due: string | null | undefined): string | null {
  return due == null || due === "" ? null : due.slice(0, 10);
}

/**
 * The rule the editor writes. A month-end task keeps a rule that fits
 * its due day (ADR 0042), so a new due day writes the rule again.
 */
function recurrenceToWrite(item: TaskFields, edit: TaskEdit): string | null {
  if (edit.recurrence == null || edit.due == null) {
    return edit.recurrence;
  }
  const moved = dayOf(edit.due) !== dayOf(item.data?.due);
  return monthEndRule(edit.recurrence, edit.due, moved);
}

/**
 * The note text one editor submission produces. Property edits are
 * surgical, so unknown frontmatter survives; only the body is replaced
 * wholesale. The draft was built from `expected`, so the edits apply to
 * that text, not to whatever the store last read.
 */
export function editedText(
  item: TaskFields,
  edit: TaskEdit,
  expected: string,
): string {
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
  return healDeedKind(text);
}


export function rescheduledText(
  text: string,
  data: WorkData,
  target: string,
): string {
  let next = updateProperty(text, "due", target);
  const { recurrence, due } = data;
  if (recurrence != null) {
    const moved = due?.slice(0, 10) !== target.slice(0, 10);
    next = updateProperty(
      next,
      "recurrence",
      monthEndRule(recurrence, target, moved),
    );
  }
  next = setBlockList(next, "reminders", [target]);
  return healDeedKind(next);
}
