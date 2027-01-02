import {
  dropDraft,
  failureOf,
  keepDraft,
  nextDraftId,
  type Draft,
  type Failure,
} from "@/lib/drafts/draft-file";
import { waitingDrafts } from "@/lib/drafts/returning";
import { typedBody } from "@/lib/inbox-notes/body-text";
import { splitNote } from "@/lib/inbox-notes/model";

type NoteDraft = Draft<"inbox-note">;

export type SaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "changed" }
  | { kind: "failed"; message: string };

export type NoteEdit = { draft: NoteDraft; save: SaveState };

export type NoteFile = { folder: string | null; uri: string; fileName: string };

const IDLE: SaveState = { kind: "idle" };

function isNoteDraft(draft: Draft): draft is NoteDraft {
  return draft.kind === "inbox-note";
}

function failureIn(save: SaveState, text: string): Failure | undefined {
  switch (save.kind) {
    case "failed":
      return { ...failureOf(save.message), text };
    case "changed":
      return { ...failureOf("Another app changed this note after you opened it."), text };
    default:
      return undefined;
  }
}

export type NoteEdits = ReturnType<typeof createNoteEdits>;

export function createNoteEdits() {
  let edits = waitingDrafts()
    .filter(isNoteDraft)
    .map((draft): NoteEdit => {
      const { failure } = draft;
      return { draft, save: failure == null ? IDLE : { kind: "failed", message: failure.message } };
    });
  const listeners = new Set<() => void>();

  const set = (next: NoteEdit[]) => {
    edits = next;
    listeners.forEach((listener) => listener());
  };
  const find = (folder: string | null, uri: string) =>
    edits.find(({ draft: { fields } }) => fields.folder === folder && fields.uri === uri) ?? null;
  const end = (id: number) => {
    dropDraft({ kind: "inbox-note", id });
    set(edits.filter(({ draft }) => draft.id !== id));
  };
  const mark = (id: number, save: SaveState, sent = "") => {
    if (save.kind !== "saving") {
      const draft = edits.find((edit) => edit.draft.id === id)?.draft;
      if (draft != null) {
        keep({ ...draft, failure: failureIn(save, sent) });
      }
    }
    set(edits.map((edit) => (edit.draft.id === id ? { ...edit, save } : edit)));
  };
  const keep = (draft: NoteDraft) => {
    keepDraft(draft);
    const known = edits.some((edit) => edit.draft.id === draft.id);
    set(
      known
        ? edits.map((edit) => (edit.draft.id === draft.id ? { ...edit, draft } : edit))
        : [{ draft, save: IDLE }, ...edits],
    );
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    list: () => edits,
    find,
    end,
    type: ({ folder, uri, fileName }: NoteFile, opened: string, typed: string) => {
      const edit = find(folder, uri);
      const old = edit?.draft;
      const base = old?.fields.base ?? opened;
      const text = typedBody(base, typed);
      if (text !== splitNote(base).body || edit?.save.kind === "saving") {
        const fields = { folder, uri, fileName, base, text };
        const { id = nextDraftId(), failure } = old ?? {};
        keep({ kind: "inbox-note", id, place: "open", failure, fields });
      } else if (old != null) {
        end(old.id);
      }
    },
    land: (id: number, saved: string, base: string): boolean => {
      const draft = edits.find((edit) => edit.draft.id === id)?.draft;
      if (draft == null || draft.fields.text === saved) {
        end(id);
        return true;
      }
      keep({ ...draft, fields: { ...draft.fields, base } });
      mark(id, IDLE);
      return false;
    },
    settle: (folder: string | null, uri: string) => {
      const edit = find(folder, uri);
      if (edit != null) {
        keep({ ...edit.draft, place: "open" });
      }
    },
    dismiss: (id: number) => {
      const draft = edits.find((edit) => edit.draft.id === id)?.draft;
      if (draft != null) {
        keep({ ...draft, place: "closed" });
      }
      mark(id, IDLE);
    },
    sweep: (folder: string | null, uri: string, onDisk: string) => {
      const { body } = splitNote(onDisk);
      edits
        .filter(({ draft: { fields } }) => fields.folder === folder && fields.uri === uri)
        .filter(({ draft, save }) => save.kind !== "saving" && draft.fields.text === body)
        .forEach(({ draft }) => end(draft.id));
    },
    mark,
  };
}
