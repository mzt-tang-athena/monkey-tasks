import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NoteChangedError, NoteUnreadableError } from "@/lib/vault/notes";
import { splitNote } from "@/lib/inbox-notes/model";
import { useVault } from "@/lib/vault/vault-provider";
import type { DraftFields } from "@/lib/drafts/draft-file";
import { useCreateNote } from "@/stores/inbox-notes/mutations/use-create-note";
import { useSaveNote } from "@/stores/inbox-notes/mutations/use-save-note";
import { inboxKey } from "@/stores/inbox-notes/query";
import { NoteEditToast } from "./components/note-edit-toast";
import { NoteEditingContext, type NoteEditing } from "./hooks/use-note-edits";
import { createNoteEdits, type SaveState } from "./lib/note-edits";

function failureOf(error: unknown): SaveState {
  if (error instanceof NoteChangedError) {
    return { kind: "changed" };
  }
  return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
}

export function NoteEditsProvider({ children }: { children: React.ReactNode }) {
  const { root } = useVault();
  const client = useQueryClient();
  const saveNote = useSaveNote();
  const createNote = useCreateNote();
  const [store] = React.useState(createNoteEdits);
  const all = React.useSyncExternalStore(store.subscribe, store.list, store.list);
  const [shown, setShown] = React.useState<string[]>([]);

  const here = React.useMemo(
    () => all.filter(({ draft }) => root != null && draft.fields.folder === root),
    [all, root],
  );

  const editing = React.useMemo<NoteEditing>(() => {
    const write = async (
      uri: string,
      put: (fields: DraftFields<"inbox-note">) => Promise<unknown>,
    ): Promise<boolean> => {
      const edit = store.find(root, uri);
      if (edit == null || edit.save.kind === "saving") {
        return false;
      }
      const { id, fields } = edit.draft;
      store.mark(id, { kind: "saving" });
      try {
        await put(fields);
        store.end(id);
        return true;
      } catch (error) {
        store.mark(id, failureOf(error));
        if (error instanceof NoteUnreadableError) {
          void client.invalidateQueries({ queryKey: inboxKey(root), exact: true });
        }
        return false;
      }
    };
    const withEdit = (uri: string, act: (id: number) => void) => {
      const edit = store.find(root, uri);
      if (edit != null) {
        act(edit.draft.id);
      }
    };

    return {
      of: (uri) => here.find(({ draft }) => draft.fields.uri === uri) ?? null,
      type: (file, opened, typed) => store.type({ folder: root, ...file }, opened, typed),
      read: (uri, onDisk) => store.sweep(root, uri, onDisk),
      settle: (uri) => store.settle(root, uri),
      show: (uri) => {
        setShown((old) => [...old, uri]);
        return () => setShown((old) => old.filter((_, at) => at !== old.indexOf(uri)));
      },
      save: (uri) =>
        write(uri, ({ fileName, base, text }) =>
          saveNote({ uri, fileName, head: splitNote(base).head, body: text, expected: base }),
        ),
      saveCopy: (uri) => write(uri, ({ text }) => createNote({ title: "", body: text })),
      keepEditing: (uri) => withEdit(uri, (id) => store.mark(id, { kind: "idle" })),
      discard: (uri) => withEdit(uri, store.end),
    };
  }, [client, createNote, here, root, saveNote, store]);

  return (
    <NoteEditingContext.Provider value={editing}>
      {children}
      {here.length > 0 ? <NoteEditToast edits={here} shown={shown} onEnd={store.end} /> : null}
    </NoteEditingContext.Provider>
  );
}
