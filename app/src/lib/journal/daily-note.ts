import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";
import { ensureFolder } from "@/lib/vault/folders";
import {
  NoteChangedError,
  NoteUnreadableError,
  createNote,
  writeNoteIfUnchanged,
} from "@/lib/vault/notes";
import { planEdit, type JournalEdit } from "./format";

/**
 * Today's note on disk, the journal's only file I/O. The grammar and
 * the edit plan live in `format.ts`.
 *
 * A read never creates. Only a save makes the folders and the note,
 * because creating on open races Obsidian's own daily-note creation
 * through sync.
 */

export const JOURNAL_DIR = "Journal";
export const DAILY_DIR = "Daily";

/** Where one day's note lives under the granted root. */
export function dailyPath(day: string): string {
  return `${JOURNAL_DIR}/${DAILY_DIR}/${day}.md`;
}

async function findNote(
  adapter: VaultReader,
  folder: string,
  fileName: string,
): Promise<string | null> {
  const entry = (await adapter.list(folder)).find(
    (candidate) => !candidate.isFolder && candidate.name === fileName,
  );
  return entry?.uri ?? null;
}

/** The note's whole text, or "" when the note or its folders are missing. */
export async function readDailyNote(
  adapter: VaultReader,
  root: string,
  day: string,
): Promise<string> {
  const journal = await adapter.findFolder(root, JOURNAL_DIR);
  const daily =
    journal == null ? null : await adapter.findFolder(journal, DAILY_DIR);
  const uri = daily == null ? null : await findNote(adapter, daily, `${day}.md`);
  return uri == null ? "" : adapter.read(uri);
}

/**
 * Save one edit. The folders and the note are found or made, the note
 * is read whole, and the write lands only if the file still holds the
 * text the edit was planned against (`NoteChangedError` otherwise).
 *
 * A retry is a fresh call, so it re-reads and never clobbers another
 * app's edit. Returns the note's text after the call and what the save
 * did, so a retry whose first try landed writes nothing.
 */
export async function editNote(
  adapter: VaultWriter,
  root: string,
  { day, base, edit }: { day: string; base: string; edit: JournalEdit },
): Promise<{ text: string; outcome: "written" | "unchanged" | "stale" }> {
  const journal = await ensureFolder(adapter, root, JOURNAL_DIR);
  const folder = await ensureFolder(adapter, journal, DAILY_DIR);
  const fileName = `${day}.md`;

  // The second pass runs only when another writer made the note between
  // the list and the create.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const uri = await findNote(adapter, folder, fileName);
    if (uri == null) {
      if (edit.kind !== "append" || base !== "") {
        // The note this edit names is gone, so there is nothing to edit.
        throw new NoteChangedError(dailyPath(day));
      }
      const plan = planEdit("", edit);
      if (plan.outcome !== "written") {
        return plan;
      }
      const created = await createNote(adapter, folder, fileName, plan.text);
      if (created.fileName === fileName) {
        return { text: created.text, outcome: "written" };
      }
      // The provider renamed ours to "x (1).md", so the real note exists
      // now. Drop ours and save into the one that won.
      await adapter.remove(created.uri);
      continue;
    }
    const text = await adapter.read(uri).catch((error: unknown) => {
      throw new NoteUnreadableError(uri, error);
    });
    if (text !== base && !(base === "" && edit.kind === "append")) {
      // The page this edit was planned on is not the page on disk. An
      // append planned on a missing note still lands on the one another
      // writer made in the meantime, as it did before the page had
      // lines to edit.
      throw new NoteChangedError(uri);
    }
    const plan = planEdit(text, edit);
    if (plan.outcome !== "written") {
      return plan;
    }
    await writeNoteIfUnchanged(adapter, uri, text, plan.text);
    return { text: plan.text, outcome: "written" };
  }
  throw new Error(`${dailyPath(day)} could not be found or created`);
}
