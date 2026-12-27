import * as React from "react";
import {
  dropDraft,
  keepDraft,
  nextDraftId,
  type Draft,
  type TaskDraftKind,
} from "@/lib/drafts/draft-file";
import { endReturn, returnedDraft, waitingDrafts } from "@/lib/drafts/returning";
import { taskFromText } from "@/stores/tasks/task-notes";
import type { TaskEdit, TaskItem } from "@/types/task";
import { draftOf, isWorkNote } from "../lib/draft";
import type { Session } from "../lib/session";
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

function holds(edit: TaskEdit, kind: TaskDraftKind, typed: string): boolean {
  return FIELDS[kind].savedAs(typed, edit) === FIELDS[kind].heldBy(edit);
}

function whenTyped({ fields }: TaskDraft): TaskItem | null {
  const { uri, fileName, base } = fields;
  return taskFromText({ id: uri, uri, fileName, name: fileName.replace(/\.md$/, "") }, base);
}

function changedElsewhere(draft: TaskDraft, task: TaskItem): boolean {
  const { heldBy } = FIELDS[draft.kind];
  const before = whenTyped(draft);
  return before?.data == null || heldBy(draftOf(before)) !== heldBy(draftOf(task));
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
  open: (task: TaskItem) => string;
  unsaved: (id: string, kind: TaskDraftKind, shown: TaskEdit) => string | null;
  settle: (id: string) => void;
  type: (task: TaskItem, kind: TaskDraftKind, text: string, session: Session) => void;
  landed: (id: string, edit: TaskEdit, written: TaskItem) => void;
  end: (draft: TaskDraft) => string | null;
  drop: (task: TaskItem) => void;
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
    const end = (draft: TaskDraft) => {
      dropDraft(draft);
      const isDraft = ({ id }: TaskDraft) => id === draft.id;
      const holder = [...held.keys()].find((id) => of(id).some(isDraft)) ?? null;
      if (holder != null) {
        held.set(holder, of(holder).filter((each) => !isDraft(each)));
      }
      return holder;
    };
    const every = (task: TaskItem) => {
      const mine = of(task.id);
      const others = waiting().filter(
        ({ id, fields }) => fields.uri === task.uri && !mine.some((each) => each.id === id),
      );
      return [...mine, ...others];
    };

    return {
      returned: () => {
        const draft = returnedDraft("task-name") ?? returnedDraft("task-note");
        if (draft != null) {
          endReturn();
        }
        return draft;
      },
      sweep: (tasks) => {
        const uris = new Set(tasks.filter(isWorkNote).map(({ uri }) => uri));
        waiting()
          .filter((draft) => tasks.some((task) => hasLanded(draft, task)))
          .forEach(end);
        return waiting().filter(({ fields }) => !uris.has(fields.uri));
      },
      open: (task) => {
        const found = every(task);
        const left = found.filter((draft) => !hasLanded(draft, task));
        found.filter((draft) => !left.includes(draft)).forEach(end);
        const newest = left.filter(
          (draft) => left.find(({ kind }) => kind === draft.kind) === draft,
        );
        held.set(task.id, newest);
        return newest.find((draft) => changedElsewhere(draft, task))?.fields.base ?? task.text;
      },
      unsaved: (id, kind, shown) =>
        of(id).find((draft) => draft.kind === kind && !holds(shown, kind, draft.fields.text))
          ?.fields.text ?? null,
      settle: (id) => of(id).forEach((draft) => put(id, { ...draft, open: true })),
      type: (task, kind, typed, { draft: shown, write, base }) => {
        const old = of(task.id).find((draft) => draft.kind === kind);
        const back = holds(shown, kind, typed);
        if (back && write.kind === "idle") {
          if (old != null) {
            end(old);
          }
          return;
        }
        const { uri, fileName } = task;
        const text = back ? FIELDS[kind].heldBy(shown) : typed;
        const fields = { folder, uri, fileName, base: old?.fields.base ?? base, text };
        put(task.id, { kind, id: old?.id ?? nextDraftId(), open: true, fields });
      },
      landed: (id, edit, { uri, fileName, text: base }) => {
        for (const draft of of(id)) {
          if (holds(edit, draft.kind, draft.fields.text)) {
            end(draft);
          } else {
            put(id, { ...draft, fields: { ...draft.fields, uri, fileName, base } });
          }
        }
      },
      end,
      drop: (task) => every(task).forEach(end),
    };
  }, [folder]);
}
