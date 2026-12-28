import { MAIN_LIST } from "@/lib/list-tabs";
import { ruleWords, upcoming } from "@/lib/recurrence";
import { bodyWithoutReferences, linkTarget, referenceLines } from "@/lib/references/links";
import {
  changedFields,
  draftOf,
  fieldsOf,
  isEmptyEdit,
  keptEdit,
  overReferenceText,
  seenIn,
  type EditField,
} from "@/lib/task-edit";
import type { TaskEnd } from "@/lib/work-rules";
import type { TaskEdit } from "@/types/task";
import { kindWords, noteText, statusWords } from "../model";
import { apart, differencesOf, readsTheSame, type Differences, type Pair } from "./differences";
import { stillTaken, type Session } from "./session";
import { whenWords } from "./when";

export type ClashRow = { title: string } & Differences;

export type Clash = { lines: string[]; rows: ClashRow[]; canKeepMine: boolean };

type Words = (edit: TaskEdit, today: Date) => string;

const NEXT_DATES = 3;

const repeatWords: Words = ({ recurrence, due }) =>
  recurrence == null ? "Doesn't repeat" : (ruleWords(recurrence, due) ?? "Custom repeat");

const repeatDates: Words = (edit, today) => {
  const { recurrence, due } = edit;
  const dates = recurrence == null || due == null ? null : upcoming(recurrence, due, NEXT_DATES);
  const words = repeatWords(edit, today);
  return dates == null ? words : `${words}: ${dates.map((at) => whenWords(at, today)).join("; ")}`;
};

const SHOWN: Record<Exclude<EditField, "name" | "body">, { title: string; words: Words[] }> = {
  kind: { title: "Kind", words: [({ kind }) => kindWords(kind)] },
  status: {
    title: "Status",
    words: [({ status }) => (status == null ? "No status" : statusWords(status))],
  },
  list: { title: "List", words: [({ list }) => list ?? MAIN_LIST] },
  due: {
    title: "Due",
    words: [({ due }, today) => (due == null ? "No date" : whenWords(due, today))],
  },
  recurrence: { title: "Repeat", words: [repeatWords, repeatDates] },
  reminders: {
    title: "Reminders",
    words: [
      ({ reminders }, today) =>
        [...reminders].sort().map((at) => whenWords(at, today)).join(", ") || "No reminders",
    ],
  },
  alertWeight: {
    title: "Alarm",
    words: [({ alertWeight }) => (alertWeight === "harsh" ? "On" : "Off")],
  },
};

function asWritten(value: string | string[] | null | undefined): string {
  return Array.isArray(value) ? value.join("\n") : (value ?? "");
}

function whole(title: string, pair: Pair): ClashRow {
  return { title, brief: [pair], hidden: 0, whole: [pair], isCut: false };
}

function linesOf(text: string): string[] {
  return text === "" ? [] : text.split(/\r?\n/);
}

function referencesShown(mine: string, theirs: string): [string[], string[]] {
  const [a, b] = [referenceLines(mine), referenceLines(theirs)];
  const texts = [...a, ...b].filter(({ isLink }) => !isLink).map(({ line }) => line);
  const show = ({ line, isLink }: (typeof a)[number]) => {
    const name = linkTarget(line);
    return isLink && line === `[[${name}]]` && !texts.includes(name) ? name : line;
  };
  return [a.map(show), b.map(show)];
}

function bodyRows(mine: string, theirs: string): ClashRow[] {
  const prose = (body: string) => linesOf(noteText(bodyWithoutReferences(body)));
  const rows = [
    { title: "Note", ...differencesOf(prose(mine), prose(theirs), "No note") },
    { title: "Reference", ...differencesOf(...referencesShown(mine, theirs), "No reference") },
  ].filter((row) => row.whole.length > 0);
  return rows.length > 0 || mine === theirs
    ? rows
    : [{ title: "Note", ...differencesOf(mine.split("\n"), theirs.split("\n"), "No note") }];
}

function rowsOf(field: EditField, mine: TaskEdit, theirs: TaskEdit, today: Date): ClashRow[] {
  if (field === "body") {
    return bodyRows(mine.body, theirs.body);
  }
  if (field === "name") {
    return [{ title: "Name", ...differencesOf([mine.name], [theirs.name], "No name") }];
  }
  const { title, words } = SHOWN[field];
  const told = words
    .map((say) => ({ mine: say(mine, today), theirs: say(theirs, today) }))
    .find((pair) => !readsTheSame(pair.mine, pair.theirs));
  return [whole(title, told ?? apart(asWritten(mine[field]), asWritten(theirs[field]), "Not set"))];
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
  const mine = overReferenceText(draft, base, theirs);
  const kept = keptEdit(mine, base, theirs, taken);
  const refused = (["kind", "status"] as const).find(
    (field) =>
      theirs.end !== "open" && field in changedFields(draft, kept) && !taken.includes(field),
  );
  const canKeepMine = refused == null || !isEmptyEdit(changedFields(kept, draftOf(base)));
  const closed = found.end === "done" || found.end === "dropped";
  const differs = changedFields(kept, theirs);
  const keptAfterAll = session.taken.filter((field) => field in differs && !taken.includes(field));
  const fields = [...new Set([...fieldsOf(found), ...keptAfterAll])].filter(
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
    rows: fields.flatMap((field) => rowsOf(field, mine, theirs, today)),
    canKeepMine,
  };
}
