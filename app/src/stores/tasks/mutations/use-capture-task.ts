import * as React from "react";
import { markLanded } from "@/lib/motion/entrances";
import { createNote } from "@/lib/vault/notes";
import type { CaptureTarget, ParsedCapture, TaskItem } from "@/types/task";
import { captureDraft, type NoteDraft } from "../capture-draft";
import { captureFolder } from "../load-vault";
import { insertRow, pendingId, removeRow, settleRow } from "../rows";
import { taskFromText } from "../task-notes";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";

export type CaptureVariables = {
  /** The row's provisional id. It stays the row's id after the file lands. */
  id: string;
  draft: NoteDraft;
};

const spec: VaultMutationSpec<CaptureVariables, TaskItem, undefined> = {
  label: "capture",
  // The capture bar shows its own failure, with the draft kept for
  // Retry.
  listed: false,
  // The row appears before the folder lookup and the file (ADR 0021).
  optimistic: (rows, { id, draft }) => ({
    rows: insertRow(rows, {
      id,
      uri: id,
      fileName: draft.fileName,
      name: draft.name,
      text: draft.content,
      data: draft.data,
      body: draft.body,
    }),
    context: undefined,
  }),
  async run({ id, draft }, io) {
    if (io.root == null) {
      throw new Error("connect a vault folder first");
    }
    // Dock when the move lane has made it, else Tasks where 1.4
    // writes. The app never makes Dock itself: a 1.4 install must keep
    // seeing every new note until the move.
    const folder = await captureFolder(io.adapter, io.root);
    // The provider may add " (1)" to the name. The note then carries
    // the typed name as its title, and the row takes the text that
    // really landed, so the next write builds on the right text.
    const created = await createNote(
      io.adapter,
      folder,
      draft.fileName,
      draft.content,
      draft.name,
    );
    const made = taskFromText(
      { id, uri: created.uri, fileName: created.fileName, name: draft.name },
      created.text,
    );
    if (made == null) {
      throw new Error("the captured note did not read as work");
    }
    return made;
  },
  settle: (rows, { id, draft }, created) =>
    settleRow(rows, id, draft.content, created),
  rollback: (rows, { id }) => removeRow(rows, id),
  alarms: (created) => [[null, created]],
};

/**
 * A note the planner makes has no bar to report through, so its failure
 * joins the failure list.
 */
const addSpec: VaultMutationSpec<CaptureVariables, TaskItem, undefined> = {
  ...spec,
  label: "add",
  listed: true,
};

function useNoteCreator(
  write: VaultMutationSpec<CaptureVariables, TaskItem, undefined>,
): (draft: NoteDraft) => Promise<void> {
  const { mutateAsync } = useVaultMutation(write);
  return React.useCallback(
    async (draft) => {
      const id = pendingId();
      // The row mounts under this id first, so its landing is the only
      // thing that finds the mark. The remount under its file uri
      // finds nothing (ticket 0060).
      markLanded(id);
      await mutateAsync({ id, draft });
    },
    [mutateAsync],
  );
}

/**
 * Make a new note from its draft. The row shows at once and keeps its
 * id after the file lands. The promise rejects when the note could not
 * be made, so the caller can offer the same draft again.
 */
export function useCreateNote(): (draft: NoteDraft) => Promise<void> {
  return useNoteCreator(addSpec);
}

/**
 * Capture a task. Its row shows at once and keeps its id after the
 * file lands. The promise rejects when the note could not be made, so
 * the capture bar can offer the same draft again.
 */
export function useCaptureTask(): (
  parsed: ParsedCapture,
  target: CaptureTarget,
  preselectedDue?: string,
  references?: string[],
  at?: Date,
) => Promise<void> {
  const create = useNoteCreator(spec);
  return React.useCallback(
    (parsed, target, preselectedDue, references, at) =>
      create(captureDraft(parsed, target, preselectedDue, references, at)),
    [create],
  );
}
