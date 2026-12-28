import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NoteChangedError, NoteUnreadableError } from "@/lib/vault/notes";
import { splitNote } from "@/lib/inbox-notes/model";
import { joinBody } from "@/lib/vault/frontmatter";
import { useVault } from "@/lib/vault/vault-provider";
import type { DraftFields } from "@/lib/drafts/draft-file";
import { useCreateNote } from "@/stores/inbox-notes/mutations/use-create-note";
import { useSaveNote } from "@/stores/inbox-notes/mutations/use-save-note";
import { inboxKey } from "@/stores/inbox-notes/query";
import { ReportNoteEdits } from "./components/report-note-edits";
import { NoteEditingContext, type NoteEditing, type NotePage } from "./hooks/use-note-edits";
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
  const [pages, setPages] = React.useState<NotePage[]>([]);

  const here = React.useMemo(
    () => all.filter(({ draft }) => root != null && draft.fields.folder === root),
    [all, root],
  );

  const editing = React.useMemo<NoteEditing>(() => {
    const write = async (
      uri: string,
      put: (fields: DraftFields<"inbox-note">) => Promise<string>,
    ): Promise<boolean> => {
      const edit = store.find(root, uri);
      if (edit == null || edit.save.kind === "saving") {
        return false;
      }
      const { id, fields } = edit.draft;
      store.mark(id, { kind: "saving" });
      try {
        return store.land(id, fields.text, await put(fields));
      } catch (error) {
        store.mark(id, failureOf(error), fields.text);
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
      hold: (page) => {
        setPages((old) => [...old, page]);
        return () => setPages((old) => old.filter((held) => held !== page));
      },
      save: (uri, onWritten) =>
        write(uri, async ({ fileName, base, text }) => {
          const { head } = splitNote(base);
          await saveNote({ uri, fileName, head, body: text, expected: base });
          const written = joinBody(head, text);
          onWritten(written);
          return written;
        }),
      saveCopy: (uri) =>
        write(uri, async ({ base, text }) => {
          await createNote({ title: "", body: text });
          return base;
        }),
      keepEditing: (uri) => withEdit(uri, (id) => store.mark(id, { kind: "idle" })),
      discard: (uri) => withEdit(uri, store.end),
    };
  }, [client, createNote, here, root, saveNote, store]);

  return (
    <NoteEditingContext.Provider value={editing}>
      {children}
      {here.length > 0 ? (
        <ReportNoteEdits
          edits={here}
          pages={pages}
          onEnd={store.end}
          onDismiss={(id) => store.mark(id, { kind: "idle" })}
        />
      ) : null}
    </NoteEditingContext.Provider>
  );
}
