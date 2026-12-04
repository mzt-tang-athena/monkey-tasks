import type { VaultAdapter } from "@/lib/vault/adapter";
import { readNoteFiles } from "@/lib/vault/notes";
import { listsFromNotes, type ListRead } from "./list-notes";
import type { BrokenList, ListItem, TaskItem } from "@/types/task";
import { isReferenceNote, loadTasks, rowsFromNotes } from "./task-notes";
import { markOnce } from "@/lib/startup-marks";

/**
 * The one folder every work note lands in (contracts ADR
 * `20261130-work-notes-name-their-kind`). A write makes it when it is
 * missing.
 */
export const DOCK_FOLDER = "Dock";

/** The old task folder. Read until the move lands, and written never. */
export const TASKS_FOLDER = "Tasks";

/** The old deed folder. Read until the move lands, and written never. */
export const DEEDS_FOLDER = "Deeds";

/** A note name, as links and the merge compare it. */
const nameKey = (name: string) => name.toLowerCase();

/** The first note for each key, so a leftover copy never shows twice. */
function firstBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = nameKey(keyOf(item));
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * Merge the list notes read from Dock and from the old Lists folder.
 * A name in both places is taken from Dock, because Dock is where the
 * note lives after the move. A broken Dock note keeps its repair row
 * and hides the old copy, so a note that must be fixed is never
 * shadowed by the one it replaced.
 */
function mergeListReads(reads: ListRead[]): ListRead {
  const read = firstBy(
    reads.flatMap(({ lists, broken }) => [...lists, ...broken]),
    (item) => item.name,
  );
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  return {
    lists: read
      .filter((item): item is ListItem => !("errors" in item))
      .sort(byName),
    broken: read
      .filter((item): item is BrokenList => "errors" in item)
      .sort(byName),
  };
}

/**
 * The vault session for one granted root: the work notes in Dock and
 * in the two old folders, and the lists their tabs come from.
 *
 * Dock is read once, and each note goes to the read that owns its kind.
 * It is read first, so a name that a move left in two places shows
 * once, from Dock. The old folders stay read until the move lands, so
 * no note vanishes while the vault is in between. The root is the
 * folder the user picked. The folders are derived from the root on
 * every load, so a reload can never read from the wrong place. A read
 * never creates a folder: a slow listing that misses one would make a
 * second. With no work folder there are no list tabs, and the first
 * capture makes Dock.
 *
 * A deed note with a status is a deed. One in the old Deeds folder
 * without a status is a reference note, and the vault tidy moves those
 * to `Notes/`, so they show nowhere.
 */
export async function loadVault(
  adapter: VaultAdapter,
  root: string,
): Promise<{
  tasksDir: string | null;
  tasks: TaskItem[];
  lists: ListItem[];
  broken: BrokenList[];
}> {
  markOnce("load-start");
  const [dockDir, tasksDir, deedsDir] = await Promise.all([
    adapter.findFolder(root, DOCK_FOLDER),
    adapter.findFolder(root, TASKS_FOLDER),
    adapter.findFolder(root, DEEDS_FOLDER),
  ]);
  markOnce("folders-found");
  // List notes sit at Dock's root, and in the old Tasks/Lists.
  const oldListsDir =
    tasksDir == null ? null : await adapter.findFolder(tasksDir, "Lists");
  const [dockNotes, taskRows, deedRows, oldListNotes] = await Promise.all([
    readNoteFiles(adapter, dockDir),
    loadTasks(adapter, tasksDir),
    loadTasks(adapter, deedsDir, "deeds"),
    readNoteFiles(adapter, oldListsDir),
  ]);
  markOnce("load-done");
  // Two copies of one note share a file name. The display name can come
  // from a title, so the file name is the key.
  const rows = firstBy(
    [...rowsFromNotes(dockNotes), ...taskRows, ...deedRows],
    (row) => row.fileName,
  );
  const tasks = rows.filter((row) => !isReferenceNote(row));
  const { lists, broken } = mergeListReads([
    listsFromNotes(dockNotes),
    listsFromNotes(oldListNotes, { anyNote: true }),
  ]);
  return { tasksDir: dockDir ?? tasksDir, tasks, lists, broken };
}

/** The Dock folder under the root. A write makes it when it is missing. */
export async function ensureDockFolder(
  adapter: VaultAdapter,
  root: string,
): Promise<string> {
  return (
    (await adapter.findFolder(root, DOCK_FOLDER)) ??
    (await adapter.makeFolder(root, DOCK_FOLDER))
  );
}
