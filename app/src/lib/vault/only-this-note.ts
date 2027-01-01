import { sameNoteBetween, type SeenNote } from "@/lib/same-note";
import type { VaultWriter } from "./adapter";
import { NoteChangedError, readNoteFiles } from "./notes";

export class NoteTakenError extends NoteChangedError {
  constructor(uri: string) {
    super(uri);
    this.name = "NoteTakenError";
    this.message = "another note took this task's name";
  }
}

export function onlyThisNote(
  adapter: VaultWriter,
  row: SeenNote,
  rows: readonly SeenNote[],
): VaultWriter {
  const { uri } = row;
  let seen = row;

  const isStillMine = async (found: SeenNote): Promise<boolean> => {
    const folder = adapter.parentOf(uri);
    const beside = rows.filter((each) => adapter.parentOf(each.uri) === folder);
    const isSame = async (known: readonly SeenNote[]) => {
      const notRead = new Set([uri, ...known.map((each) => each.uri)]);
      return sameNoteBetween(beside, await readNoteFiles(adapter, folder, notRead))(seen, found);
    };
    const couldBe = sameNoteBetween([], [])(seen, found);
    return couldBe && ((await isSame(beside)) || (await isSame([])));
  };
  const read = async (): Promise<string> => {
    const text = await adapter.read(uri);
    if (text !== seen.text) {
      const found = { uri, text };
      if (!(await isStillMine(found))) {
        throw new NoteTakenError(uri);
      }
      seen = found;
    }
    return text;
  };

  return {
    ...adapter,
    read: (from) => (from === uri ? read() : adapter.read(from)),
    write: async (to, text) => {
      await adapter.write(to, text);
      if (to === uri) {
        seen = { uri, text };
      }
    },
    remove: async (gone) => {
      const { text } = seen;
      if (gone === uri && (await read()) !== text) {
        throw new NoteChangedError(uri);
      }
      await adapter.remove(gone);
    },
  };
}
