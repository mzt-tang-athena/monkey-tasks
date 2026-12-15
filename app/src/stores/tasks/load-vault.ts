import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { readNoteFiles } from "@/lib/vault/notes";
import { listsFromNotes, type ListRead } from "./list-notes";
import type { BrokenList, ListItem } from "@/types/task";
import {
  isReferenceNote,
  loadTasks,
  rowsFromNotes,
  type StoredTask,
} from "./task-notes";
import { markOnce } from "@/lib/startup-marks";

/** The one folder every work note lands in. */
export const DOCK_FOLDER = "Dock";

/** The old task folder. */
export const TASKS_FOLDER = "Tasks";

/** The old deed folder. */
export const DEEDS_FOLDER = "Deeds";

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

export async function loadVault(
  adapter: VaultReader,
  root: string,
): Promise<{
  tasksDir: string | null;
  tasks: StoredTask[];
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
  const oldListsDir =
    tasksDir == null ? null : await adapter.findFolder(tasksDir, "Lists");
  const [dockNotes, taskRows, deedRows, oldListNotes] = await Promise.all([
    readNoteFiles(adapter, dockDir),
    loadTasks(adapter, tasksDir),
    loadTasks(adapter, deedsDir, "deeds"),
    readNoteFiles(adapter, oldListsDir),
  ]);
  markOnce("load-done");
  const rows = [...rowsFromNotes(dockNotes), ...taskRows, ...deedRows];
  const tasks = rows.filter((row) => !isReferenceNote(row));
  const { lists, broken } = mergeListReads([
    listsFromNotes(dockNotes),
    listsFromNotes(oldListNotes, { anyNote: true }),
  ]);
  return { tasksDir: dockDir ?? tasksDir, tasks, lists, broken };
}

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
