import { MAIN_LIST } from "@/lib/list-tabs";
import { ruleWords } from "@/lib/recurrence";
import { bodyWithoutReferences, parseReferences } from "@/lib/references/links";
import {
  changedFields,
  draftOf,
  fieldsOf,
  isEmptyEdit,
  keptEdit,
  seenIn,
  type EditField,
} from "@/lib/task-edit";
import type { TaskEnd } from "@/lib/work-rules";
import type { TaskEdit } from "@/types/task";
import { kindWords, statusWords } from "../model";
import { excerpts } from "./excerpt";
import { stillTaken, type Session } from "./session";
import { whenWords } from "./when";

export type ClashRow = { title: string; mine: string; theirs: string };

export type Clash = { lines: string[]; rows: ClashRow[]; canKeepMine: boolean };

type Shown = { title: string; words: (edit: TaskEdit, today: Date) => string };

const SHOWN: Record<EditField, readonly Shown[]> = {
  name: [{ title: "Name", words: ({ name }) => name }],
  kind: [{ title: "Kind", words: ({ kind }) => kindWords(kind) }],
  status: [
    {
      title: "Status",
      words: ({ status }) => (status == null ? "No status" : statusWords(status)),
    },
  ],
  list: [{ title: "List", words: ({ list }) => list ?? MAIN_LIST }],
  due: [
    {
      title: "Due",
      words: ({ due }, today) => (due == null ? "No date" : whenWords(due, today)),
    },
  ],
  recurrence: [
    {
      title: "Repeat",
      words: ({ recurrence, due }) =>
        recurrence == null ? "Doesn't repeat" : (ruleWords(recurrence, due) ?? "Custom repeat"),
    },
  ],
  reminders: [
    {
      title: "Reminders",
      words: ({ reminders }, today) =>
        [...reminders].sort().map((at) => whenWords(at, today)).join(", ") || "No reminders",
    },
  ],
  alertWeight: [
    { title: "Alarm", words: ({ alertWeight }) => (alertWeight === "harsh" ? "On" : "Off") },
  ],
  body: [
    {
      title: "Note",
      words: ({ body }) => bodyWithoutReferences(body).replace(/\s+/g, " ").trim() || "No note",
    },
    {
      title: "Reference",
      words: ({ body }) => parseReferences(body).join(", ") || "No reference",
    },
  ],
};

function rowsOf(field: EditField, mine: TaskEdit, theirs: TaskEdit, today: Date): ClashRow[] {
  const rows = SHOWN[field].map(({ title, words }) => {
    const [shownMine, shownTheirs] = excerpts(words(mine, today), words(theirs, today));
    return { title, mine: shownMine, theirs: shownTheirs };
  });
  const differing = rows.filter((row) => row.mine !== row.theirs);
  return differing.length > 0 ? differing : rows.slice(0, 1);
}

const ENDED: Record<TaskEnd, string> = {
  done: "This task was finished after you opened it.",
  dropped: "This task was dropped after you opened it.",
  open: "This task was closed when you opened it. It is open again now.",
};

const STAYS: Record<TaskEnd, string> = {
  done: "The task stays finished",
  dropped: "The task stays dropped",
  open: "The task stays open",
};

function whatKeepMineDoes(end: TaskEnd, refused: "kind" | "status" | null, keeps: boolean) {
  if (refused == null) {
    return `Keep mine saves your change. Use theirs drops it. ${STAYS[end]}.`;
  }
  const without = `${STAYS[end]}, so it cannot take the new ${refused}.`;
  return keeps ? `Keep mine saves your other changes. ${without}` : without;
}

export function clashOf(session: Session, today: Date): Clash | null {
  const { draft, base, expected, write } = session;
  if (write.kind !== "failed" || isEmptyEdit(write.found)) {
    return null;
  }
  const { found } = write;
  const theirs = { ...seenIn(base), ...expected, ...found };
  const taken = stillTaken(session, found);
  const kept = keptEdit(draft, base, theirs, taken);
  const refused = (["kind", "status"] as const).find(
    (field) =>
      theirs.end !== "open" && field in changedFields(draft, kept) && !taken.includes(field),
  );
  const canKeepMine = refused == null || !isEmptyEdit(changedFields(kept, draftOf(base)));
  const closed = found.end === "done" || found.end === "dropped";
  const fields = fieldsOf(found).filter(
    (field) =>
      !(field === "status" && closed) &&
      !(refused != null && (field === "kind" || field === "status")),
  );
  return {
    lines: [
      found.end == null ? "This task changed after you opened it." : ENDED[found.end],
      ...(found.end != null || refused != null
        ? [whatKeepMineDoes(theirs.end, refused ?? null, canKeepMine)]
        : []),
    ],
    rows: fields.flatMap((field) => rowsOf(field, draft, theirs, today)),
    canKeepMine,
  };
}
