import type { VaultReader } from "@/lib/vault/adapter";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import { endOf } from "@/lib/work-rules";
import type { TaskItem } from "@/types/task";
import { parseStoredDate } from "@/utils/dates";
import { madeAfter, recordOf } from "./made-notes";
import { PENDING } from "./rows";
import { sameNote, spawnFileName } from "./spawn";
import { taskFromText } from "./task-notes";

export type Expected = { fileName: string; text: string };

export type NextNotes = {
  proven: TaskItem[];
  doubtful: TaskItem[];
  names: ReadonlySet<string>;
};

const ONE_TICK_MS = 60_000;

const bare = (fileName: string) => fileName.replace(/\.md$/, "");

function linkOf(note: TaskItem): string | null {
  const link = note.data?.["recurrence previous"];
  return typeof link === "string" ? link : null;
}

function targetOf(link: string): { folder: string; name: string } {
  const [target] = link.trim().replace(/^\[\[|\]\]$/g, "").split("|");
  const path = bare(target.trim()).normalize("NFC");
  const cut = path.lastIndexOf("/");
  return { folder: path.slice(0, Math.max(cut, 0)), name: path.slice(cut + 1) };
}

export function linksTo(
  adapter: Pick<VaultReader, "parentOf">,
  note: TaskItem,
  task: TaskItem,
): boolean {
  const link = linkOf(note);
  const folder = canonicalDocumentUri(adapter.parentOf(task.uri));
  if (link == null || canonicalDocumentUri(adapter.parentOf(note.uri)) !== folder) {
    return false;
  }
  const target = targetOf(link);
  const path = `/${decodeURIComponent(folder).normalize("NFC").replace(":", "/")}`;
  return (
    target.name === bare(task.fileName).normalize("NFC") &&
    (target.folder === "" || path.endsWith(`/${target.folder}`))
  );
}

function counterOf(name: string, stem: string): number | null {
  if (name === `${stem}.md`) {
    return 1;
  }
  if (!name.startsWith(`${stem} `)) {
    return null;
  }
  const match = /^(\d+)\.md$/.exec(name.slice(stem.length + 1));
  const counter = match == null ? 0 : Number(match[1]);
  return counter >= 2 ? counter : null;
}

type Moment = { at: number; day: number; hasTime: boolean };

function momentOf(stamp: string | null | undefined): Moment | null {
  const stored = stamp == null ? null : parseStoredDate(stamp);
  if (stamp == null || stored == null) {
    return null;
  }
  const seconds = Number(/\d:\d\d:(\d\d)/.exec(stamp)?.[1] ?? 0);
  return {
    at: stored.date.getTime() + seconds * 1000,
    day: new Date(stored.date).setHours(0, 0, 0, 0),
    hasTime: stored.hasTime,
  };
}

function isNewer(note: TaskItem, task: TaskItem): boolean {
  const made = momentOf(note.data?.created);
  const start = momentOf(task.data?.created);
  if (made == null || start == null) {
    return false;
  }
  return made.hasTime && start.hasTime ? made.at > start.at : made.day > start.day;
}

function tickStampedBoth(note: TaskItem, task: TaskItem): boolean {
  const made = momentOf(note.data?.created);
  const ticked = momentOf(task.data?.completed);
  if (made == null || ticked == null || !made.hasTime || !ticked.hasTime) {
    return false;
  }
  return made.at >= ticked.at && made.at - ticked.at <= ONE_TICK_MS;
}

function hasTheNameATickGives({ data, fileName }: TaskItem): boolean {
  return (
    data?.title != null &&
    data.due != null &&
    fileName === spawnFileName(data.title, data.due, new Set())
  );
}

async function readIfThere(adapter: VaultReader, uri: string): Promise<string | null> {
  try {
    return await adapter.read(uri);
  } catch (error) {
    if ((await adapter.list(adapter.parentOf(uri))).some((entry) => entry.uri === uri)) {
      throw error;
    }
    return null;
  }
}

export async function nextNotesOf(
  adapter: VaultReader,
  task: TaskItem,
  rows: readonly TaskItem[],
  expected: Expected | null,
): Promise<NextNotes> {
  const recorded = new Set(madeAfter(task).map(canonicalDocumentUri));
  const linked = rows.filter(
    (row) => !row.uri.startsWith(PENDING) && linksTo(adapter, row, task),
  );
  if (expected == null && recorded.size === 0 && linked.length === 0) {
    return { proven: [], doubtful: [], names: new Set() };
  }
  const entries = await adapter.list(adapter.parentOf(task.uri));
  const names = new Set(entries.map(({ name }) => name));
  const named = entries
    .flatMap(({ uri, name, isFolder }) => {
      const counter = expected == null ? null : counterOf(name, bare(expected.fileName));
      const isRecorded = recorded.has(canonicalDocumentUri(uri));
      return isFolder || (counter == null && !isRecorded)
        ? []
        : [{ uri, counter: counter ?? Infinity }];
    })
    .sort((a, b) => a.counter - b.counter);
  const found = new Map<string, TaskItem>();
  for (const uri of new Set([...named, ...linked].map((each) => each.uri))) {
    const text = await readIfThere(adapter, uri);
    const row = rows.find((candidate) => candidate.uri === uri);
    const fileName = entries.find((entry) => entry.uri === uri)?.name ?? row?.fileName ?? "";
    const note =
      text == null
        ? null
        : taskFromText({ ...(row ?? { id: uri, uri, name: bare(fileName) }), fileName }, text);
    if (note != null && linksTo(adapter, note, task)) {
      found.set(uri, note);
    }
  }
  const candidates = [...found.values()];

  const strangers = candidates.filter((note) => recordOf(note) == null);
  const doubtful = (proven: TaskItem[]) =>
    strangers.filter((note) => !proven.includes(note) && isNewer(note, task));
  const byRecord = candidates.filter(
    (note) => recordOf(note)?.previous.created === task.data?.created,
  );
  if (byRecord.length > 0) {
    return { proven: byRecord, doubtful: doubtful(byRecord), names };
  }
  const stamped = strangers.filter((note) => tickStampedBoth(note, task));
  const byVault =
    endOf(task) === "done"
      ? stamped.filter((note) => stamped.length === 1 && hasTheNameATickGives(note))
      : strangers.filter(
          (note) =>
            expected != null &&
            isNewer(note, task) &&
            hasTheNameATickGives(note) &&
            sameNote(note.text, expected.text),
        );
  return { proven: byVault, doubtful: doubtful(byVault), names };
}

export function isNamedAs(note: TaskItem, fileName: string): boolean {
  return counterOf(note.fileName, bare(fileName)) != null;
}

export function strayNextOf(
  task: TaskItem,
  rows: readonly TaskItem[],
  names: ReadonlySet<string>,
): TaskItem | null {
  const known = new Set(
    [...names, ...rows.map((row) => row.fileName)].map((name) => bare(name).normalize("NFC")),
  );
  const stray = rows.find((row) => {
    const link = linkOf(row);
    return (
      link != null &&
      Boolean(task.data?.recurrence) &&
      endOf(row) === "open" &&
      !known.has(targetOf(link).name) &&
      tickStampedBoth(row, task)
    );
  });
  return stray ?? null;
}
