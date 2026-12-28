import { MAIN_LIST } from "@/lib/list-tabs";
import { ruleWords, upcoming } from "@/lib/recurrence";
import { linkTarget, partsOf, REFERENCE_HEADING } from "@/lib/references/links";
import {
  changedFields,
  draftOf,
  fieldsOf,
  isEmptyEdit,
  seenIn,
  type EditField,
  type SeenTask,
} from "@/lib/task-edit";
import { taskAfter } from "@/lib/vault/save-task-edit";
import type { TaskEnd } from "@/lib/work-rules";
import { kindWords, statusWords } from "../model";
import { apart, differencesOf, readsTheSame, type Differences, type Pair } from "./differences";
import { fieldsGivenUp, type Session } from "./session";
import { whenWords } from "./when";

export type ClashRow = { title: string } & Differences;

export type Clash = { lines: string[]; rows: ClashRow[]; canKeepMine: boolean };

type Words = (after: SeenTask, today: Date) => string;

const NEXT_DATES = 3;

const isToldByKind = (mine: SeenTask, theirs: SeenTask) =>
  theirs.end !== "open" && mine.kind !== theirs.kind;

const repeatWords: Words = ({ recurrence, due }) =>
  recurrence == null ? "Doesn't repeat" : (ruleWords(recurrence, due) ?? "Custom repeat");

const repeatDates: Words = (after, today) => {
  const { recurrence, due } = after;
  const dates = recurrence == null || due == null ? null : upcoming(recurrence, due, NEXT_DATES);
  const words = repeatWords(after, today);
  return dates == null ? words : `${words}: ${dates.map((at) => whenWords(at, today)).join("; ")}`;
};

const SHOWN: Record<Exclude<keyof SeenTask, "name" | "body">, { title: string; words: Words[] }> = {
  kind: {
    title: "Kind",
    words: [
      ({ kind, status, end }) =>
        end === "open" || status == null ? kindWords(kind) : `${kindWords(kind)}, ${statusWords(status)}`,
    ],
  },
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
  end: {
    title: "State",
    words: [({ end }) => ({ open: "Open", done: "Finished", dropped: "Dropped" })[end]],
  },
};

function asWritten(value: string | string[] | null | undefined): string {
  return Array.isArray(value) ? value.join("\n") : (value ?? "");
}

function whole(title: string, pair: Pair): ClashRow {
  return { title, brief: [pair], hidden: 0, whole: [pair], isCut: false };
}

const LINK = /^\[\[([^\]]+)\]\]$/;

function withoutEdges(lines: string[]): string[] {
  const isEmpty = lines.every((line) => line.trim() === "");
  return isEmpty ? [] : lines.slice(lines[0] === "" ? 1 : 0, lines.at(-1) === "" ? -1 : undefined);
}

function linesOf(body: string) {
  const all = body.split(/\r?\n/);
  const { head, heading = "", section, tail } = partsOf(body) ?? { head: all, section: [], tail: [] };
  const under = withoutEdges(section.map(({ line }) => line));
  const isPlain = heading === "" || (heading === `## ${REFERENCE_HEADING}` && under.length > 0);
  return {
    all: withoutEdges(all),
    note: withoutEdges(head),
    reference: isPlain ? under : [heading, ...under],
    links: section.filter(({ isLink }) => isLink).map(({ line }) => line),
    tail: tail.join("\n"),
  };
}

function bodyRows(mine: string, theirs: string): ClashRow[] {
  const [a, b] = [linesOf(mine), linesOf(theirs)];
  const texts = [a, b].flatMap(({ reference, links }) =>
    reference.filter((line) => !links.includes(line)).map((line) => line.trim()),
  );
  const named = (line: string) => {
    const name = LINK.exec(line)?.[1];
    return name != null && name === linkTarget(line) && !texts.includes(name) ? name : line;
  };
  const rows =
    a.tail === b.tail
      ? [
          { title: "Note", ...differencesOf(a.note, b.note, "No note") },
          {
            title: "Reference",
            ...differencesOf(a.reference.map(named), b.reference.map(named), "No reference"),
          },
        ]
      : [{ title: "Note", ...differencesOf(a.all, b.all, "No note") }];
  const shown = rows.filter((row) => row.whole.length > 0);
  return shown.length > 0
    ? shown
    : [{ title: "Note", ...differencesOf(mine.split("\n"), theirs.split("\n"), "No note") }];
}

function rowsOf(field: keyof SeenTask, mine: SeenTask, theirs: SeenTask, today: Date): ClashRow[] {
  if (field === "body") {
    return bodyRows(mine.body, theirs.body);
  }
  if (field === "name") {
    return [{ title: "Name", ...differencesOf([mine.name], [theirs.name], "No name") }];
  }
  if (field === "status" && isToldByKind(mine, theirs)) {
    return [];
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

const NEW: Partial<Record<EditField, string>> = {
  due: "due date",
  recurrence: "repeat",
  alertWeight: "alarm",
};

const STAYS: Record<TaskEnd, string> = {
  done: "The task stays finished",
  dropped: "The task stays dropped",
  open: "The task stays open",
};

function whatKeepMineDoes(end: TaskEnd, refused: string[], keeps: boolean): string {
  if (refused.length === 0) {
    return `Keep mine saves your change. Use theirs drops it. ${STAYS[end]}.`;
  }
  const named = refused.join(", ").replace(/, ([^,]*)$/, " or $1");
  const without = `${STAYS[end]}, so it cannot take the new ${named}.`;
  return keeps ? `Keep mine saves your other changes. ${without}` : without;
}

export function clashOf(session: Session, today: Date): Clash | null {
  const { draft: edit, base, write } = session;
  if (write.kind !== "failed" || write.note == null) {
    return null;
  }
  const { found, note } = write;
  const givenUp = fieldsGivenUp(session, write);
  const mine = taskAfter(note, { edit, base, taken: givenUp.mine });
  const theirs = taskAfter(note, { edit, base, taken: givenUp.theirs });
  const written = changedFields(mine, seenIn(note));
  const lost = changedFields(changedFields(edit, draftOf(base)), mine);
  const refused = fieldsOf(lost)
    .filter((field) => lost[field] != null && !(field in written) && !givenUp.mine.includes(field))
    .map((field) => NEW[field] ?? field);
  const differs = changedFields(mine, theirs);
  const canKeepMine = !isEmptyEdit(differs);
  return {
    lines: [
      found.end == null ? "This task changed after you opened it." : ENDED[found.end],
      ...(found.end != null || refused.length > 0
        ? [whatKeepMineDoes(theirs.end, refused, canKeepMine)]
        : []),
    ],
    rows: (Object.keys(differs) as (keyof SeenTask)[]).flatMap((field) =>
      rowsOf(field, mine, theirs, today),
    ),
    canKeepMine,
  };
}
