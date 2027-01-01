import * as React from "react";
import {
  dropDraft,
  holdsWhatFailed,
  isTaskDraft,
  keepDraft,
  nextDraftId,
  type Draft,
  type Failure,
  type TaskDraftKind,
} from "@/lib/drafts/draft-file";
import { endReturn, returnedDraft, waitingDrafts } from "@/lib/drafts/returning";
import { changedFields, draftOf, type SeenTask } from "@/lib/task-edit";
import { endOf } from "@/lib/work-rules";
import { replaceBody } from "@/lib/vault/frontmatter";
import { taskFromText } from "@/stores/tasks/task-notes";
import type { TaskEdit, TaskItem } from "@/types/task";
import { isWorkNote } from "../lib/draft";
import type { Session, WriteJob } from "../lib/session";
import { noteText } from "../model";

type TaskDraft = Draft<TaskDraftKind>;

const FIELDS: Record<
  TaskDraftKind,
  {
    field: "name" | "body";
    savedAs: (typed: string, edit: TaskEdit) => string;
    heldBy: (edit: TaskEdit) => string;
  }
> = {
  "task-name": {
    field: "name",
    savedAs: (typed, edit) => typed.trim() || edit.name,
    heldBy: (edit) => edit.name,
  },
  "task-note": {
    field: "body",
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

function expectedBy(drafts: TaskDraft[], task: TaskItem): Partial<TaskEdit> {
  const clashing = drafts.filter((draft) => changedElsewhere(draft, task));
  return Object.fromEntries(
    clashing.map((draft) => {
      const { field } = FIELDS[draft.kind];
      const before = whenTyped(draft);
      return [field, before?.data == null ? "" : draftOf(before)[field]];
    }),
  );
}

function endWhenTyped(drafts: TaskDraft[], task: TaskItem): Partial<SeenTask> {
  const before = drafts
    .map(whenTyped)
    .find((each) => each?.data != null && endOf(each) !== endOf(task));
  return before == null ? {} : { end: endOf(before) };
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


export type TaskDrafts = {
  returned: () => TaskDraft | null;
  sweep: (tasks: TaskItem[]) => TaskDraft[];
  open: (task: TaskItem) => Partial<SeenTask>;
  unsaved: (id: string, kind: TaskDraftKind, shown: TaskEdit) => string | null;
  settle: (id: string) => void;
  fail: (id: string, edit: TaskEdit, base: TaskItem, failure: Failure) => void;
  type: (task: TaskItem, kind: TaskDraftKind, text: string, session: Session) => void;
  landed: (id: string, job: WriteJob, written: TaskItem) => Partial<TaskEdit>;
  end: (draft: TaskDraft) => string | null;
  dropWhatFailed: (task: Pick<TaskItem, "id" | "uri">) => void;
  drop: (task: Pick<TaskItem, "id" | "uri">) => void;
};

export function useTaskDrafts(folder: string | null): TaskDrafts {
  const [held] = React.useState(() => new Map<string, TaskDraft[]>());
  return React.useMemo(() => {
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
    const every = (task: Pick<TaskItem, "id" | "uri">) => {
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
        return { ...expectedBy(newest, task), ...endWhenTyped(newest, task) };
      },
      unsaved: (id, kind, shown) =>
        of(id).find((draft) => draft.kind === kind && !holds(shown, kind, draft.fields.text))
          ?.fields.text ?? null,
      settle: (id) => of(id).forEach((draft) => put(id, { ...draft, open: true })),
      fail: (id, edit, base, failure) => {
        const sent = changedFields(edit, draftOf(base));
        of(id)
          .filter(({ kind }) => FIELDS[kind].field in sent)
          .forEach((draft) => {
            const typed = draft.fields.text;
            const text = holds(edit, draft.kind, typed) ? typed : FIELDS[draft.kind].heldBy(edit);
            put(id, { ...draft, failure: { ...failure, text } });
          });
      },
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
        const fields = { folder, uri, fileName, base: old?.fields.base ?? base.text, text };
        const { id = nextDraftId(), failure } = old ?? {};
        put(task.id, { kind, id, open: true, failure, fields });
      },
      landed: (id, { edit, base, taken }, written) => {
        const saved = changedFields(edit, draftOf(base));
        const { uri, fileName, text } = written;
        for (const draft of of(id)) {
          const { field } = FIELDS[draft.kind];
          const { text: typed, base: before } = draft.fields;
          if (holds(edit, draft.kind, typed) || holds(draftOf(written), draft.kind, typed)) {
            end(draft);
          } else {
            const wroteBody = field === "body" && !taken.includes(field);
            const shown = wroteBody ? replaceBody(text, edit.body) : text;
            const from = field in saved ? shown : before;
            const fields = { ...draft.fields, uri, fileName, base: from };
            put(id, { ...draft, failure: undefined, fields });
          }
        }
        return expectedBy(of(id), written);
      },
      end,
      dropWhatFailed: (task) =>
        every(task).forEach((draft) =>
          draft.failure != null && holdsWhatFailed(draft)
            ? end(draft)
            : put(task.id, { ...draft, failure: undefined }),
        ),
      drop: (task) => every(task).forEach(end),
    };
  }, [folder, held]);
}
