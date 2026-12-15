import * as React from "react";
import { markLanded } from "@/lib/motion/entrances";
import type { CaptureTarget, ParsedCapture, TaskItem } from "@/types/task";
import { captureDraft, type NoteDraft } from "../capture-draft";
import { insertRow, pendingId, removeRow, settleRow } from "../rows";
import { optimisticRevision } from "../revision";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";

export type CaptureVariables = {
  id: string;
  draft: NoteDraft;
};

function optimisticCapture(
  rows: TaskItem[],
  { id, draft }: CaptureVariables,
): { rows: TaskItem[]; context: string } {
  const row: TaskItem = {
    id,
    rev: optimisticRevision(),
    name: draft.name,
    data: draft.data,
    body: draft.body,
  };
  return { rows: insertRow(rows, row), context: row.rev };
}

const spec: VaultMutationSpec<CaptureVariables, TaskItem, string> = {
  label: "capture",
  listed: false,
  optimistic: optimisticCapture,
  async run({ id, draft }, io) {
    return io.store.create(id, draft);
  },
  settle: (rows, { id }, created, token) =>
    settleRow(rows, id, token ?? "", created),
  rollback: (rows, { id }) => removeRow(rows, id),
  alarms: (created) => [[null, created]],
};

const addSpec: VaultMutationSpec<CaptureVariables, TaskItem, string> = {
  ...spec,
  label: "add",
  listed: true,
};

function useNoteCreator(
  write: VaultMutationSpec<CaptureVariables, TaskItem, string>,
): (draft: NoteDraft) => Promise<void> {
  const { mutateAsync } = useVaultMutation(write);
  return React.useCallback(
    async (draft) => {
      const id = pendingId();
      markLanded(id);
      await mutateAsync({ id, draft });
    },
    [mutateAsync],
  );
}

export function useCreateNote(): (draft: NoteDraft) => Promise<void> {
  return useNoteCreator(addSpec);
}

export function useCaptureTask(): (
  parsed: ParsedCapture,
  target: CaptureTarget,
  preselectedDue?: string,
  references?: string[],
) => Promise<void> {
  const create = useNoteCreator(spec);
  return React.useCallback(
    (parsed, target, preselectedDue, references = []) =>
      create(captureDraft(parsed, target, preselectedDue, references)),
    [create],
  );
}
