import { isSameNote, namesItsSecond, type SeenNote } from "@/lib/same-note";
import { healDeedKind, parseWorkNote } from "@/lib/work-note";
import type { TaskItem } from "@/types/task";
import type { VaultWriter } from "./adapter";
import { NoteChangedError, readNoteFiles, type NoteText } from "./notes";

export class NoteTakenError extends NoteChangedError {
  constructor(uri: string) {
    super(uri);
    this.name = "NoteTakenError";
    this.message = "another note took this task's name";
  }
}

function noteFrom({ uri, fileName, text }: NoteText): SeenNote {
  return { uri, text, data: parseWorkNote(fileName, healDeedKind(text)).data };
}

export function onlyThisNote(
  adapter: VaultWriter,
  row: TaskItem,
  rows: readonly TaskItem[],
): VaultWriter {
  const { uri, fileName } = row;
  let seen: SeenNote = row;

  const newcomers = async () => {
    const known = new Set([uri, ...rows.map((each) => each.uri)]);
    return (await readNoteFiles(adapter, adapter.parentOf(uri), known)).map(noteFrom);
  };
  const read = async (): Promise<string> => {
    const text = await adapter.read(uri);
    if (text !== seen.text) {
      const found = noteFrom({ uri, fileName, text });
      if (!isSameNote(seen, found, namesItsSecond(seen) ? [] : await newcomers())) {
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
        seen = noteFrom({ uri, fileName, text });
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
