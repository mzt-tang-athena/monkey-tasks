import { listFrontmatter, validateNote } from "@monkey-tasks/schemas";
import { bareKind } from "@/lib/work-note";
import type { VaultAdapter } from "@/lib/vault/adapter";
import { readNoteFiles, type NoteText } from "@/lib/vault/notes";
import { formatIssues } from "@/utils/schema-errors";
import type { BrokenList, ListItem } from "@/types/task";

/** What the Lists folder holds: the usable tabs and the notes to fix. */
export type ListRead = {
  lists: ListItem[];
  broken: BrokenList[];
};

/** One note read for the list tabs. */
export type ParsedList = {
  /** The tab's name, or null when the note is not a usable list. */
  name: string | null;
  /** The note names the list kind, so the list read owns it. */
  list: boolean;
  errors: string[];
};

/**
 * A note is a list when its frontmatter kind is the wikilink
 * [[lists]]. The tab's name is the file name, so a note renamed in the
 * vault renames the tab on the next read. A note that fails the
 * frontmatter returns no name and its issues, so the store can offer
 * it for repair instead of hiding it.
 */
export function parseListNote(fileName: string, text: string): ParsedList {
  const result = validateNote(fileName, text, listFrontmatter);
  const list = bareKind(result.note.values.kind) === "lists";
  if (result.data == null) {
    return {
      name: null,
      list,
      errors: result.errors ? formatIssues(result.errors.issues) : [],
    };
  }
  return { name: fileName.replace(/\.md$/, ""), list: true, errors: [] };
}

/**
 * The list notes among notes a folder read already holds, sorted by
 * name. Dock holds the work notes beside the lists, so only a note
 * that names the list kind is a candidate there. The old Lists folder
 * held nothing else, so `anyNote` reads every note in it, and a note
 * with no kind at all is reported as broken instead of vanishing. A
 * note that fails the list frontmatter is reported as broken, never
 * counted as a tab.
 */
export function listsFromNotes(
  notes: NoteText[],
  { anyNote = false }: { anyNote?: boolean } = {},
): ListRead {
  const read = notes
    .map(({ fileName, uri, text }) => {
      const { name, list, errors } = parseListNote(fileName, text);
      return {
        name: name ?? fileName.replace(/\.md$/, ""),
        uri,
        errors,
        list,
      };
    })
    .filter((item) => anyNote || item.list);
  const lists = read
    .filter((item) => item.errors.length === 0)
    .map(({ name, uri }) => ({ name, uri }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const broken = read
    .filter((item) => item.errors.length > 0)
    .map(({ name, uri, errors }) => ({ name, uri, errors }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { lists, broken };
}

/**
 * The list notes in one folder: Dock's root after the move, or the old
 * Tasks/Lists. A null folder reads nothing, so a vault with no list
 * folder keeps the fixed Main tab. An unreadable note is dropped like
 * before.
 */
export async function loadLists(
  adapter: VaultAdapter,
  folder: string | null,
  options: { anyNote?: boolean } = {},
): Promise<ListRead> {
  return listsFromNotes(await readNoteFiles(adapter, folder), options);
}
