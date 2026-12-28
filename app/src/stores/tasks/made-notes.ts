import { deleteJson, listJson, readJson, writeJson } from "@/lib/alerts/json-store";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import type { TaskItem } from "@/types/task";
import { fingerprint } from "@/utils/fingerprint";
import { contentHash } from "./spawn";

export type MadeNote = {
  previous: { uri: string; created: string };
  next: { uri: string; created: string };
  hash: string | null;
};

const PREFIX = "monkey-tasks-made-";
const addressOf = (uri: string) => fingerprint(canonicalDocumentUri(uri));
const isSameUri = (a: string, b: string) => canonicalDocumentUri(a) === canonicalDocumentUri(b);

export const MADE_NOTES_KEPT = 100;

type Named = MadeNote["next"];

function identityOf({ uri, data }: TaskItem): Named | null {
  return data?.created ? { uri, created: data.created } : null;
}

function parseIdentity(value: unknown): Named | null {
  const { uri, created } = (value ?? {}) as Partial<Named>;
  return typeof uri === "string" && typeof created === "string" ? { uri, created } : null;
}

function parseMade(value: unknown): MadeNote | null {
  const fields = (value ?? {}) as Record<keyof MadeNote, unknown>;
  const previous = parseIdentity(fields.previous);
  const next = parseIdentity(fields.next);
  return previous == null || next == null
    ? null
    : { previous, next, hash: typeof fields.hash === "string" ? fields.hash : null };
}

function kept(uri: string, end: "previous" | "next") {
  const address = addressOf(uri);
  return listJson(PREFIX)
    .filter((name) => name.includes(end === "next" ? `-${address}.json` : `-${address}-`))
    .flatMap((name) => {
      const made = parseMade(readJson(name, name));
      return made != null && isSameUri(made[end].uri, uri) ? [{ name, made }] : [];
    });
}

export function recordOf(next: TaskItem): MadeNote | null {
  const found = kept(next.uri, "next").find(
    ({ made }) => made.next.created === next.data?.created,
  );
  return found?.made ?? null;
}

export function madeAfter(previous: TaskItem): string[] {
  return kept(previous.uri, "previous")
    .filter(({ made }) => made.previous.created === previous.data?.created)
    .map(({ made }) => made.next.uri);
}

export function forgetNote(uri: string): void {
  for (const { name } of [...kept(uri, "next"), ...kept(uri, "previous")]) {
    deleteJson(name, name);
  }
}

export function keepMadeNote(
  task: TaskItem,
  note: TaskItem,
  hash: string | null,
  now: number = Date.now(),
): void {
  kept(note.uri, "next").forEach(({ name }) => deleteJson(name, name));
  const previous = identityOf(task);
  const next = identityOf(note);
  if (previous == null || next == null) {
    return;
  }
  const name = `${PREFIX}${now}-${addressOf(previous.uri)}-${addressOf(next.uri)}.json`;
  writeJson(name, name, { previous, next, hash } satisfies MadeNote);
  listJson(PREFIX)
    .sort()
    .slice(0, -MADE_NOTES_KEPT)
    .forEach((old) => deleteJson(old, old));
}

export function followMadeNote(uri: string, before: string, after: string): void {
  for (const { name, made } of kept(uri, "next")) {
    if (made.hash === contentHash(before)) {
      writeJson(name, name, { ...made, hash: contentHash(after) });
    }
  }
}
