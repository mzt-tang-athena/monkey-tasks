import { deleteJson, listJson, readJson, writeJson } from "@/lib/alerts/json-store";
import { canonicalDocumentUri } from "@/lib/vault/document-uri";
import { fingerprint } from "@/utils/fingerprint";
import { sameNote } from "./spawn";

export type MadeNote = {
  previous: string;
  uri: string;
  text: string | null;
};

const PREFIX = "monkey-tasks-made-";
const addressOf = (uri: string) => fingerprint(canonicalDocumentUri(uri));
const isSameUri = (a: string, b: string) => canonicalDocumentUri(a) === canonicalDocumentUri(b);

export const MADE_NOTES_KEPT = 100;

function parseMade(value: unknown): MadeNote | null {
  const { previous, uri, text } = (value ?? {}) as Partial<MadeNote>;
  return typeof previous === "string" && typeof uri === "string"
    ? { previous, uri, text: typeof text === "string" ? text : null }
    : null;
}

function kept(part: string, matches: (made: MadeNote) => boolean) {
  return listJson(PREFIX)
    .filter((name) => name.includes(part))
    .sort()
    .reverse()
    .flatMap((name) => {
      const made = parseMade(readJson(name, name));
      return made != null && matches(made) ? [{ name, made }] : [];
    });
}

const keptAs = (uri: string) =>
  kept(`-${addressOf(uri)}.json`, (made) => isSameUri(made.uri, uri));

export function madeNote(uri: string): MadeNote | null {
  return keptAs(uri)[0]?.made ?? null;
}

export function madeAfter(previous: string): MadeNote[] {
  return kept(`-${addressOf(previous)}-`, (made) => isSameUri(made.previous, previous)).map(
    ({ made }) => made,
  );
}

export function dropMadeNote(uri: string): void {
  keptAs(uri).forEach(({ name }) => deleteJson(name, name));
}

export function keepMadeNote(made: MadeNote, now: number = Date.now()): void {
  dropMadeNote(made.uri);
  const name = `${PREFIX}${now}-${addressOf(made.previous)}-${addressOf(made.uri)}.json`;
  writeJson(name, name, made);
  listJson(PREFIX)
    .sort()
    .slice(0, -MADE_NOTES_KEPT)
    .forEach((old) => deleteJson(old, old));
}

export function followMadeNote(uri: string, before: string, after: string): void {
  for (const { name, made } of keptAs(uri)) {
    if (before !== after && made.text != null && sameNote(made.text, before)) {
      writeJson(name, name, { ...made, text: after });
    }
  }
}
