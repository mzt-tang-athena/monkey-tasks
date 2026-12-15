import type { VaultWriter } from "@/lib/vault/adapter";
import { keepTypedName, writeNoteIfUnchanged } from "@/lib/vault/notes";
import { updateProperty } from "@/lib/vault/frontmatter";
import { editedText } from "./edit-text";
import { renameNote } from "@/lib/vault/rename";
import { safeFileName } from "@/lib/vault/file-name";
import { parseWorkNote } from "@/lib/work-note";
import type { StoredTask, TaskEdit } from "@/types/task";

export async function saveTaskEdit(
  adapter: VaultWriter,
  item: StoredTask,
  edit: TaskEdit,
  expected: string = item.text,
): Promise<StoredTask> {
  const text = editedText(item, edit, expected);

  // A titled note uses its file name as an address, so a rename edits
  // the title instead of creating a new file. An untitled note keeps
  // the old behaviour, where the name is the file name.
  const titled = item.data?.title != null;
  const requestedName = `${safeFileName(edit.name)}.md`;
  const renaming = !titled && requestedName !== item.fileName;
  let uri = item.uri;
  let fileName = item.fileName;
  let written: string;
  if (renaming) {
    // The provider may adjust the file name it was handed, so the row
    // reads the name the file really has.
    const renamed = await renameNote(
      adapter,
      item.uri,
      requestedName,
      text,
      expected,
      edit.name,
    );
    uri = renamed.uri;
    fileName = renamed.fileName;
    written = renamed.text;
  } else {
    // An untitled note with no rename can still need a title: the
    // cleaned name matches the file, but the typed name does not, as
    // with "Pay bill: water" in "Pay bill water.md".
    written = titled
      ? updateProperty(text, "title", edit.name)
      : keepTypedName(text, item.fileName, edit.name);
    await writeNoteIfUnchanged(adapter, item.uri, expected, written);
  }

  const note = parseWorkNote(fileName, written);
  return {
    id: uri,
    uri,
    fileName,
    name: edit.name,
    text: written,
    data: note.data,
    body: note.body,
    ...(item.folder == null ? {} : { folder: item.folder }),
    ...(note.warnings.length > 0 ? { warnings: note.warnings } : {}),
  };
}
