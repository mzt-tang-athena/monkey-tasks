import type { VaultAdapter } from "@/lib/vault/adapter";
import { WORK_RULES } from "@/lib/work-rules";
import { hasStatus, healDeedKind, parseWorkNote } from "@/lib/work-note";
import { settleLimited } from "@/utils/settle-limited";
import type { TaskItem } from "@/types/task";

/** The most note reads the vault has open at once. */
export const READS_IN_FLIGHT = 32;

/** The base fields of a row, before its file text is read. */
export type TaskBase = {
  id: string;
  uri: string;
  fileName: string;
  name: string;
  /** Set for a note in `Deeds/`; absent means `Tasks/`. */
  folder?: TaskItem["folder"];
};

/**
 * A note in `Deeds/` with no status is a reference note, not a deed.
 * It shows nowhere for now, until the vault tidy moves it to `Notes/`
 * (ticket `20261124-deed-vault-tidy`). A note with a status is a deed
 * the app keeps, even when it needs repair.
 */
export function isReferenceNote(row: TaskItem): boolean {
  return row.folder === "deeds" && row.data == null && !hasStatus(row.text);
}

/**
 * One task note as the store carries it, from its file text. The
 * vault read and the retry after a write conflict both build rows
 * here, so a re-read row is shaped like a loaded one. The row keeps
 * the text on disk, so a write still checks against it, and reads it
 * as a deed when the 1.4 app wrote the task kind onto it.
 *
 * A quest or a series returns null: it parsed, and the app keeps no row
 * for it until its planner ticket. One that fails its schema keeps its
 * row, so it lands in the repair block instead of vanishing.
 */
export function taskFromText(base: TaskBase, text: string): TaskItem | null {
  const parsed = parseWorkNote(base.fileName, healDeedKind(base.folder, text));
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

export async function loadTasks(
  adapter: VaultAdapter,
  dirUri: string | null,
  folder?: TaskItem["folder"],
): Promise<TaskItem[]> {
  if (dirUri == null) {
    return [];
  }
  const entries = await adapter.list(dirUri);
  const files = entries.filter(
    (entry) => !entry.isFolder && entry.name.endsWith(".md"),
  );
  // One unreadable entry (a folder named "Notes.md", a revoked grant)
  // must not blank the whole list, so failures are dropped per file.
  // The reads run in a pool, so a big vault never opens every note at
  // once (ADR 20261125-notes-read-on-the-io-pool).
  const settled = await settleLimited(
    files,
    READS_IN_FLIGHT,
    async (file): Promise<TaskItem | null> => {
      const text = await adapter.read(file.uri);
      return taskFromText(
        {
          id: file.uri,
          uri: file.uri,
          fileName: file.name,
          // A spawned occurrence carries a date-suffixed file name, so
          // the display name comes from its title.
          name: file.name.replace(/\.md$/, ""),
          ...(folder == null ? {} : { folder }),
        },
        text,
      );
    },
  );
  return settled.flatMap((outcome) =>
    outcome.status === "fulfilled" && outcome.value != null
      ? [outcome.value]
      : [],
  );
}
