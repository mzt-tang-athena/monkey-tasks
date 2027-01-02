import type { VaultReader, VaultWriter } from "./adapter";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import { updateProperty } from "./frontmatter";
import { settleLimited } from "@/utils/settle-limited";

/** The most note reads the vault has open at once. */
export const READS_IN_FLIGHT = 32;

/** One note file as the folder read found it. */
export type NoteText = {
  uri: string;
  fileName: string;
  text: string;
};

/**
 * Every note file in a folder, read in a pool so a big vault never
 * opens every note at once (ADR 20261125-notes-read-on-the-io-pool).
 * One unreadable entry (a folder named "Notes.md", a revoked grant) is
 * dropped, so it never blanks the whole list. A null folder reads
 * nothing.
 */
export async function readNoteFiles(
  adapter: VaultReader,
  folder: string | null,
  urisToSkip: ReadonlySet<string> = new Set(),
): Promise<NoteText[]> {
  if (folder == null) {
    return [];
  }
  const entries = await adapter.list(folder);
  const files = entries.filter(
    (entry) => !entry.isFolder && entry.name.endsWith(".md") && !urisToSkip.has(entry.uri),
  );
  const settled = await settleLimited(
    files,
    READS_IN_FLIGHT,
    async (file) => ({
      uri: file.uri,
      fileName: file.name,
      text: await adapter.read(file.uri),
    }),
  );
  return settled.flatMap((outcome) =>
    outcome.status === "fulfilled" ? [outcome.value] : [],
  );
}

/** Another writer changed the file between the read and the write. */
export class NoteChangedError extends Error {
  readonly uri: string;

  constructor(uri: string) {
    super("the note changed on disk");
    this.name = "NoteChangedError";
    this.uri = uri;
  }
}

/** The file could not be read back, so the write cannot be checked. */
export class NoteUnreadableError extends Error {
  readonly uri: string;
  readonly reason: unknown;

  constructor(uri: string, reason: unknown) {
    super("the note could not be read");
    this.name = "NoteUnreadableError";
    this.uri = uri;
    this.reason = reason;
  }
}

/**
 * Write only when the file still holds the text the caller started
 * from. Every write is a read-modify-write cycle, and another writer
 * (Obsidian, the sync client, another device) can land between the
 * two. A plain write would drop that change without a word.
 */
export async function writeNoteIfUnchanged(
  adapter: VaultWriter,
  uri: string,
  expected: string,
  next: string,
): Promise<void> {
  let current: string;
  try {
    current = await adapter.read(uri);
  } catch (error) {
    throw error instanceof NoteChangedError ? error : new NoteUnreadableError(uri, error);
  }
  if (current !== expected) {
    throw new NoteChangedError(uri);
  }
  // The app log counts real file writes: a file name, never a body.
  recordBreadcrumb("write", fileNameOf(uri));
  await adapter.write(uri, next);
}

/**
 * The note's file name, for the log. A SAF document id holds the
 * folder path with its slashes written as `%2F`, so the URI's own last
 * slash is not the one before the name.
 */
export function fileNameOf(uri: string): string {
  let path = uri;
  try {
    path = decodeURIComponent(uri);
  } catch {
    // A URI with a stray `%` keeps its raw text. The log still names
    // the file the last slash sees.
  }
  return path.slice(path.lastIndexOf("/") + 1);
}

/**
 * Write `name` as the note's title when the file name does not hold
 * it (ADR 0028). A file name can differ from the typed name in two
 * ways: the app cleans characters a provider refuses, and the provider
 * appends " (1)" to a name that is taken. The display prefers the
 * title, so the row keeps the name the user typed after the next read.
 */
export function keepTypedName(
  text: string,
  fileName: string,
  name: string,
): string {
  return fileName.replace(/\.md$/, "") === name
    ? text
    : updateProperty(text, "title", name);
}

/**
 * Create a note file in a folder and write it. The document provider
 * appends " (1)" when the requested name is taken, so the result
 * carries the name the file really got. When a title is given and the
 * file name does not hold it, the title is written into the note.
 *
 * The text goes in with the create, built for the name asked for. Only
 * when the provider picked another name is the title written again. If
 * that write fails, the new file goes too, so the caller never keeps a
 * note it was told failed.
 */
export async function createNote(
  adapter: VaultWriter,
  folderUri: string,
  fileName: string,
  content: string,
  title?: string,
): Promise<{ uri: string; fileName: string; text: string }> {
  const asked =
    title == null ? content : keepTypedName(content, fileName, title);
  recordBreadcrumb("write", "a new note");
  const created = await adapter.create(folderUri, fileName, asked);
  const text =
    title == null ? content : keepTypedName(content, created.fileName, title);
  if (text !== asked) {
    try {
      recordBreadcrumb("write", "a new note");
      await adapter.write(created.uri, text);
    } catch (error) {
      await adapter.remove(created.uri).catch(() => undefined);
      throw error;
    }
  }
  return { ...created, text };
}
