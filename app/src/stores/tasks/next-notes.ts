import type { VaultReader } from "@/lib/vault/adapter";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import { endOf } from "@/lib/work-rules";
import type { TaskItem } from "@/types/task";
import { parseStoredDate } from "@/utils/dates";
import { madeAfter } from "./made-notes";
import { PENDING } from "./rows";
import { taskFromText } from "./task-notes";

export type NextNotes = {
  notes: TaskItem[];
  named: TaskItem | null;
  names: ReadonlySet<string>;
};

const ONE_TICK_MS = 60_000;

const bare = (fileName: string) => fileName.replace(/\.md$/, "");

function linkOf(note: TaskItem): string | null {
  const link = note.data?.["recurrence previous"];
  return typeof link === "string" ? link : null;
}

function linkedName(link: string): string {
  const [target] = link.trim().replace(/^\[\[|\]\]$/g, "").split("|");
  return bare(target.slice(target.lastIndexOf("/") + 1).trim()).normalize("NFC");
}

export function linksTo(note: TaskItem, task: TaskItem): boolean {
  const link = linkOf(note);
  return link != null && linkedName(link) === bare(task.fileName).normalize("NFC");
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
  name: string | null,
): Promise<NextNotes> {
  const madeUris = new Set(madeAfter(task.uri).map(({ uri }) => canonicalDocumentUri(uri)));
  const linked = rows
    .filter((row) => !row.uri.startsWith(PENDING) && linksTo(row, task))
    .map(({ uri }) => uri);
  if (name == null && madeUris.size === 0 && linked.length === 0) {
    return { notes: [], named: null, names: new Set() };
  }
  const entries = await adapter.list(adapter.parentOf(task.uri));
  const inFolder = new Map(entries.map((entry) => [entry.uri, entry.name]));
  const named = entries
    .flatMap((entry) => {
      const counter =
        name == null || entry.isFolder ? null : counterOf(entry.name, bare(name));
      return counter == null ? [] : [{ uri: entry.uri, counter }];
    })
    .sort((a, b) => a.counter - b.counter)
    .map(({ uri }) => uri);
  const made = entries
    .map(({ uri }) => uri)
    .filter((uri) => madeUris.has(canonicalDocumentUri(uri)));

  const notes: TaskItem[] = [];
  for (const uri of new Set([...named, ...made, ...linked])) {
    const text = await readIfThere(adapter, uri);
    const row = rows.find((candidate) => candidate.uri === uri);
    const fileName = inFolder.get(uri) ?? row?.fileName ?? "";
    const note =
      text == null
        ? null
        : taskFromText(row ?? { id: uri, uri, fileName, name: bare(fileName) }, text);
    if (note != null && linksTo(note, task)) {
      notes.push(note);
    }
  }
  return {
    notes,
    named: notes.find(({ uri }) => named.includes(uri)) ?? null,
    names: new Set(inFolder.values()),
  };
}

function minuteOf(stamp: string | null | undefined): number | null {
  const stored = stamp == null ? null : parseStoredDate(stamp);
  return stored?.hasTime ? stored.date.getTime() : null;
}

export function strayNextOf(
  task: TaskItem,
  rows: readonly TaskItem[],
  names: ReadonlySet<string>,
): TaskItem | null {
  const ticked = minuteOf(task.data?.completed);
  const known = new Set(
    [...names, ...rows.map((row) => row.fileName)].map((name) => bare(name).normalize("NFC")),
  );
  const stray = rows.find((row) => {
    const link = linkOf(row);
    const created = minuteOf(row.data?.created);
    return (
      link != null &&
      ticked != null &&
      Boolean(task.data?.recurrence) &&
      created != null &&
      endOf(row) === "open" &&
      !known.has(linkedName(link)) &&
      Math.abs(ticked - created) <= ONE_TICK_MS
    );
  });
  return stray ?? null;
}
