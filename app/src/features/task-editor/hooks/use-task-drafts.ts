import * as React from "react";
import {
  dropDraft,
  keepDraft,
  nextDraftId,
  type Draft,
  type TaskDraftKind,
} from "@/lib/drafts/draft-file";
import { endReturn, markSending, returnedDraft, waitingDrafts } from "@/lib/drafts/returning";
import { taskFromText } from "@/stores/tasks/task-notes";
import type { TaskEdit, TaskItem } from "@/types/task";
import { draftOf, isWorkNote } from "../lib/draft";
import { noteText } from "../model";

type TaskDraft = Draft<TaskDraftKind>;

const FIELDS: Record<
  TaskDraftKind,
  { savedAs: (typed: string, edit: TaskEdit) => string; heldBy: (edit: TaskEdit) => string }
> = {
  "task-name": {
    savedAs: (typed, edit) => typed.trim() || edit.name,
    heldBy: (edit) => edit.name,
  },
  "task-note": {
    savedAs: noteText,
    heldBy: (edit) => noteText(edit.body),
  },
};

export function holds(edit: TaskEdit, kind: TaskDraftKind, typed: string): boolean {
  return FIELDS[kind].savedAs(typed, edit) === FIELDS[kind].heldBy(edit);
}

function whenTyped({ fields }: TaskDraft): TaskItem | null {
  const { uri, fileName, base } = fields;
  return taskFromText({ id: uri, uri, fileName, name: fileName.replace(/\.md$/, "") }, base);
}

function changedElsewhere(draft: TaskDraft, task: TaskItem): boolean {
  const { heldBy } = FIELDS[draft.kind];
  const before = whenTyped(draft);
  return before == null || heldBy(draftOf(before)) !== heldBy(draftOf(task));
}

function isSameTask(draft: TaskDraft, task: TaskItem): boolean {
  if (task.uri === draft.fields.uri) {
    return true;
  }
  const created = task.data?.created;
  return (
    draft.kind === "task-name" &&
    created != null &&
    created === whenTyped(draft)?.data?.created
  );
}

function hasLanded(draft: TaskDraft, task: TaskItem): boolean {
  return isSameTask(draft, task) && holds(draftOf(task), draft.kind, draft.fields.text);
}

function isTaskDraft(draft: Draft): draft is TaskDraft {
  return draft.kind === "task-name" || draft.kind === "task-note";
}

export type TaskDrafts = {
  returned: () => TaskDraft | null;
  sweep: (tasks: TaskItem[]) => TaskDraft[];
  open: (task: TaskItem) => { drafts: TaskDraft[]; base: string };
  settle: (id: string) => void;
  type: (task: TaskItem, kind: TaskDraftKind, text: string, base: string) => void;
  markSending: (id: string) => () => void;
  landed: (id: string, edit: TaskEdit, written: TaskItem) => void;
  drop: (id: string) => void;
};

export function useTaskDrafts(folder: string | null): TaskDrafts {
  return React.useMemo(() => {
    const held = new Map<string, TaskDraft[]>();
    const of = (id: string) => held.get(id) ?? [];
    const waiting = () =>
      waitingDrafts()
        .filter(isTaskDraft)
        .filter((draft) => draft.fields.folder === folder);
    const put = (id: string, draft: TaskDraft) => {
      keepDraft(draft);
      held.set(id, [...of(id).filter(({ kind }) => kind !== draft.kind), draft]);
    };
    const remove = (id: string, draft: TaskDraft) => {
      dropDraft(draft);
      held.set(id, of(id).filter((each) => each !== draft));
    };

    return {
      returned: () => {
        const draft = returnedDraft("task-name") ?? returnedDraft("task-note");
        if (draft != null) {
          endReturn();
        }
        return draft?.fields.folder === folder ? draft : null;
      },
      sweep: (tasks) => {
        const uris = new Set(tasks.filter(isWorkNote).map(({ uri }) => uri));
        waiting()
          .filter((draft) => tasks.some((task) => hasLanded(draft, task)))
          .forEach(dropDraft);
        return waiting().filter(({ fields }) => !uris.has(fields.uri));
      },
      open: (task) => {
        const drafts =
          of(task.id).length > 0
            ? of(task.id)
            : waiting().filter(
                (draft) => draft.fields.uri === task.uri && !hasLanded(draft, task),
              );
        held.set(task.id, drafts);
        const clash = drafts.find((draft) => changedElsewhere(draft, task));
        return { drafts, base: clash?.fields.base ?? task.text };
      },
      settle: (id) => of(id).forEach((draft) => put(id, { ...draft, open: true })),
      type: (task, kind, text, base) => {
        const old = of(task.id).find((draft) => draft.kind === kind);
        if (holds(draftOf(task), kind, text)) {
          if (old != null) {
            remove(task.id, old);
          }
          return;
        }
        const { uri, fileName } = task;
        const fields = { folder, uri, fileName, base: old?.fields.base ?? base, text };
        put(task.id, { kind, id: old?.id ?? nextDraftId(), open: true, fields });
      },
      markSending: (id) => {
        const settles = of(id).map(markSending);
        return () => settles.forEach((settle) => settle());
      },
      landed: (id, edit, { uri, fileName, text: base }) => {
        for (const draft of of(id)) {
          if (holds(edit, draft.kind, draft.fields.text)) {
            remove(id, draft);
          } else {
            put(id, { ...draft, fields: { ...draft.fields, uri, fileName, base } });
          }
        }
      },
      drop: (id) => of(id).forEach((draft) => remove(id, draft)),
    };
  }, [folder]);
}
