import type { VaultAdapter } from "@/lib/vault/adapter";
import { readNoteFiles, type NoteText } from "@/lib/vault/notes";
import { WORK_RULES } from "@/lib/work-rules";
import { hasStatus, healDeedKind, parseWorkNote } from "@/lib/work-note";
import type { TaskItem } from "@/types/task";

/** The base fields of a row, before its file text is read. */
export type TaskBase = {
  id: string;
  uri: string;
  fileName: string;
  name: string;
  /** Set for a note in the old `Deeds/` folder. */
  folder?: TaskItem["folder"];
};

/**
 * A note in `Deeds/` with no status is a reference note, not a deed.
 * It shows nowhere for now, until the vault tidy moves it to `Notes/`
 * (ticket `20261124-deed-vault-tidy`).
 */
export function isReferenceNote(row: TaskItem): boolean {
  return row.folder === "deeds" && row.data == null && !hasStatus(row.text);
}

/**
 * One task note as the store carries it, from its file text. The
 * vault read and the retry after a write conflict both build rows
 * here, so a re-read row is shaped like a loaded one. The row keeps
 * the text on disk, so a write still checks against it.
 *
 * A quest or a series returns null: it parsed, and the app keeps no row
 * for it until its planner ticket. A list note returns null too, since
 * the list read owns it. One that fails its schema keeps its row, so it
 * lands in the repair block instead of vanishing.
 */
export function taskFromText(base: TaskBase, text: string): TaskItem | null {
  const parsed = parseWorkNote(base.fileName, healDeedKind(text));
  if (parsed.list) {
    return null;
  }
  const owed = parsed.kind == null || WORK_RULES[parsed.kind].owed;
  if (!owed && parsed.errors == null) {
    return null;
  }
  const row: TaskItem = {
    ...base,
    text,
    data: parsed.data,
    body: parsed.body,
    name: parsed.data?.title ?? base.name,
  };
  if (parsed.errors != null) {
    return { ...row, errors: parsed.errors };
  }
  return parsed.warnings.length > 0 ? { ...row, warnings: parsed.warnings } : row;
}

/**
 * The work rows among notes a folder read already holds. A spawned
 * occurrence carries a date-suffixed file name, so the display name
 * comes from its title.
 */
export function rowsFromNotes(
  notes: NoteText[],
  folder?: TaskItem["folder"],
): TaskItem[] {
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
  adapter: VaultAdapter,
  dirUri: string | null,
  folder?: TaskItem["folder"],
): Promise<TaskItem[]> {
  return rowsFromNotes(await readNoteFiles(adapter, dirUri), folder);
}
