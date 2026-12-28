import * as React from "react";
import type { NoteEdit, NoteFile } from "../lib/note-edits";

export type NotePage = { uri: string; focused: boolean; comeBack: () => void };

export type NoteEditing = {
  of: (uri: string) => NoteEdit | null;
  type: (file: Omit<NoteFile, "folder">, opened: string, typed: string) => void;
  read: (uri: string, onDisk: string) => void;
  settle: (uri: string) => void;
  hold: (page: NotePage) => () => void;
  save: (uri: string, onWritten: (text: string) => void) => Promise<boolean>;
  saveCopy: (uri: string) => Promise<boolean>;
  keepEditing: (uri: string) => void;
  discard: (uri: string) => void;
};

export const NoteEditingContext = React.createContext<NoteEditing | null>(null);

export function useNoteEdits(): NoteEditing {
  const editing = React.useContext(NoteEditingContext);
  if (editing == null) {
    throw new Error("useNoteEdits needs a NoteEditsProvider");
  }
  return editing;
}
