import type { VaultReader } from "@/lib/vault/adapter";
import { readNoteFiles, type NoteText } from "@/lib/vault/notes";
import { keepsRow } from "@/lib/work-rules";
import { hasStatus, healDeedKind, parseWorkNote } from "@/lib/work-note";
import type { StoredTask, TaskItem } from "@/types/task";
import { taskRevision } from "./revision";

export type { StoredTask };

/** The base fields of a row, before its file text is read. */
export type TaskBase = {
  id: string;
  uri: string;
  fileName: string;
  name: string;
  /** Set for a note in the old `Deeds/` folder. */
  folder?: "deeds";
};

/** The public shape of one stored row: no file, no raw text. */
export function toPublicTask(task: StoredTask): TaskItem {
  return {
    id: task.id,
    rev: task.rev,
    name: task.name,
    data: task.data,
    ...(task.frontmatter == null ? {} : { frontmatter: task.frontmatter }),
    body: task.body,
    ...(task.errors == null ? {} : { errors: task.errors }),
    ...(task.warnings == null ? {} : { warnings: task.warnings }),
  };
}

/**
 * A note in `Deeds/` with no status is a reference note, not a deed.
 * It shows nowhere for now, until the vault tidy moves it to `Notes/`
 * (ticket `20261124-deed-vault-tidy`).
 */
export function isReferenceNote(row: StoredTask): boolean {
  return row.folder === "deeds" && row.data == null && !hasStatus(row.text);
}

/**
 * One task note as the vault store carries it, from its file text.
 * A list note returns null, since the list read owns it. One that
 * fails its schema keeps its row, so it lands in repair instead of
 * vanishing.
 */
export function taskFromText(base: TaskBase, text: string): StoredTask | null {
  const parsed = parseWorkNote(base.fileName, healDeedKind(text));
  if (parsed.list) {
    return null;
  }
  if (!keepsRow(parsed.kind) && parsed.errors == null) {
    return null;
  }
  const row: StoredTask = {
    ...base,
    rev: taskRevision(text),
    text,
    data: parsed.data,
    body: parsed.body,
    name: parsed.data?.title ?? base.name,
  };
  if (parsed.data == null) {
    row.frontmatter = parsed.frontmatter;
  }
  if (parsed.errors != null) {
    return { ...row, errors: parsed.errors };
  }
  return parsed.warnings.length > 0 ? { ...row, warnings: parsed.warnings } : row;
}

/** The work rows among notes a folder read already holds. */
export function rowsFromNotes(
  notes: NoteText[],
  folder?: "deeds",
): StoredTask[] {
  return notes.flatMap((note) => {
    const row = taskFromText(
      {
        id: note.uri,
        uri: note.uri,
        fileName: note.fileName,
        name: note.fileName.replace(/\.md$/, ""),
        ...(folder == null ? {} : { folder }),
      },
      note.text,
    );
    return row == null ? [] : [row];
  });
}

export async function loadTasks(
  adapter: VaultReader,
  dirUri: string | null,
  folder?: "deeds",
): Promise<StoredTask[]> {
  return rowsFromNotes(await readNoteFiles(adapter, dirUri), folder);
}
