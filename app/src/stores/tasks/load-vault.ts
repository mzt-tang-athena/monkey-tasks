import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { readNoteFiles } from "@/lib/vault/notes";
import { listsFromNotes, type ListRead } from "./list-notes";
import type { BrokenList, ListItem, TaskItem } from "@/types/task";
import { isReferenceNote, loadTasks, rowsFromNotes } from "./task-notes";
import { markOnce } from "@/lib/startup-marks";

/**
 * The one folder every work note lands in (contracts ADR
 * `20261130-work-notes-name-their-kind`). A write uses it only once it
 * exists; the move lane makes it.
 */
export const DOCK_FOLDER = "Dock";

/** The old task folder. Read until the move lands, and written only
    while Dock is missing. */
export const TASKS_FOLDER = "Tasks";

/** The old deed folder. Read until the move lands, and written never. */
export const DEEDS_FOLDER = "Deeds";

/**
 * Merge the list notes read from Dock and from the old Lists folder. A
 * name in both places shows both notes, each with its own uri, so a
 * repair or a write reaches one file. A broken Dock note keeps its
 * repair row beside the old copy.
 */
function mergeListReads(reads: ListRead[]): ListRead {
  const all = reads.flatMap(({ lists, broken }) => [...lists, ...broken]);
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  return {
    lists: all
      .filter((item): item is ListItem => !("errors" in item))
      .sort(byName),
    broken: all
      .filter((item): item is BrokenList => "errors" in item)
      .sort(byName),
  };
}

/**
 * The vault session for one granted root: the work notes in Dock and
 * in the two old folders, and the lists their tabs come from.
 *
 * Dock is read once, and each note goes to the read that owns its kind.
 * A name that a half-done move left in two folders shows as two rows,
 * because each row carries its own uri and a write must reach one file.
 * The old folders stay read until the move lands, so no note vanishes
 * while the vault is in between. The root is the folder the user
 * picked. The folders are derived from the root on every load, so a
 * reload can never read from the wrong place. A read never creates a
 * folder: a slow listing that misses one would make a second. With no
 * work folder there are no list tabs.
 *
 * A deed note with a status is a deed. One in the old Deeds folder
 * without a status is a reference note, and the vault tidy moves those
 * to `Notes/`, so they show nowhere.
 */
export async function loadVault(
  adapter: VaultReader,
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
  // A name in two folders is two notes, not one. The display name can
  // come from a title, so the file name is no key for a merge.
  const rows = [...rowsFromNotes(dockNotes), ...taskRows, ...deedRows];
  const tasks = rows.filter((row) => !isReferenceNote(row));
  const { lists, broken } = mergeListReads([
    listsFromNotes(dockNotes),
    listsFromNotes(oldListNotes, { anyNote: true }),
  ]);
  return { tasksDir: dockDir ?? tasksDir, tasks, lists, broken };
}

/**
 * The folder a capture writes. Dock when the vault already has it,
 * because the move lane makes it first. Otherwise Tasks, where 1.4
 * writes, so a 1.4 install keeps seeing every new note until the move.
 * The app never makes Dock itself.
 */
export async function captureFolder(
  adapter: VaultWriter,
  root: string,
): Promise<string> {
  const dock = await adapter.findFolder(root, DOCK_FOLDER);
  if (dock != null) {
    return dock;
  }
  return (
    (await adapter.findFolder(root, TASKS_FOLDER)) ??
    (await adapter.makeFolder(root, TASKS_FOLDER))
  );
}
