import * as React from "react";
import { markLanded } from "@/lib/motion/entrances";
import type { TaskItem, WorkData } from "@/types/task";
import { nowStamp } from "@/utils/dates";
import { insertRow, pendingId, removeRow, resolveId, settleRow } from "../rows";
import { optimisticRevision } from "../revision";
import { evergreenDraft } from "../evergreen-drafts";
import { useVaultMutation, type VaultMutationSpec } from "./use-vault-mutation";
import { useCreateNote } from "./use-capture-task";

export function useAddEvergreen(): (name: string) => Promise<void> {
  const create = useCreateNote();
  return React.useCallback((name) => create(evergreenDraft(name)), [create]);
}

type PlaceVariables = {
  id: string;
  evergreen: TaskItem;
  due: string;
  created: string;
};

function preview(evergreen: TaskItem, due: string, created: string): TaskItem {
  const title = evergreen.data?.title ?? evergreen.name;
  return {
    id: "",
    rev: optimisticRevision(),
    name: title,
    body: "",
    data: {
      kind: "[[tasks]]",
      created,
      title,
      due,
      series: `[[${evergreen.name}]]`,
      "alert weight": "quiet",
    } as WorkData,
  };
}

const placeSpec: VaultMutationSpec<PlaceVariables, TaskItem, string> = {
  label: "add",
  optimistic(rows, { id, evergreen, due, created }) {
    const made = { ...preview(evergreen, due, created), id };
    return { rows: insertRow(rows, made), context: made.rev };
  },
  async run({ evergreen, due, created }, io) {
    return io.store.placeOccurrence(
      resolveId(io.rows(), evergreen.id),
      due,
      created,
    );
  },
  settle: (rows, { id }, made, token) => settleRow(rows, id, token ?? "", made),
  rollback: (rows, { id }) => removeRow(rows, id),
  alarms: (made) => [[null, made]],
};

export function usePlaceEvergreen(): (
  evergreen: TaskItem,
  due: string,
) => Promise<void> {
  const { mutateAsync } = useVaultMutation(placeSpec);
  return React.useCallback(
    async (evergreen, due) => {
      const id = pendingId();
      markLanded(id);
      await mutateAsync({ id, evergreen, due, created: nowStamp() }).catch(
        () => undefined,
      );
    },
    [mutateAsync],
  );
}
