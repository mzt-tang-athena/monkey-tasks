import { listFrontmatter, validateNote } from "@monkey-tasks/schemas";
import { bareKind } from "@/lib/work-note";
import type { NoteText } from "@/lib/vault/notes";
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

export function listsFromNotes(
  notes: NoteText[],
  { anyNote = false }: { anyNote?: boolean } = {},
): ListRead {
  const read = notes
    .map(({ fileName, uri, text }) => {
      const { name, list, errors } = parseListNote(fileName, text);
      return {
        name: name ?? fileName.replace(/\.md$/, ""),
        id: uri,
        errors,
        list,
      };
    })
    .filter((item) => anyNote || item.list);
  const lists = read
    .filter((item) => item.errors.length === 0)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const broken = read
    .filter((item) => item.errors.length > 0)
    .map(({ id, name, errors }) => ({ id, name, errors }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { lists, broken };
}
