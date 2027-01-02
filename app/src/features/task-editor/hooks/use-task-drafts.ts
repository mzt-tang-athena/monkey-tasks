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
import { bornWith, sameNoteBetween } from "@/lib/same-note";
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

function isNoteTyped({ fields }: TaskDraft, there: TaskItem, tasks: TaskItem[]): boolean {
  const { uri, base, beside } = fields;
  return sameNoteBetween(beside, tasks)({ uri, text: base }, there);
}

function hasLanded(draft: TaskDraft, task: TaskItem): boolean {
  return isSameTask(draft, task) && holds(draftOf(task), draft.kind, draft.fields.text);
}


export type TaskDrafts = {
  returned: () => TaskDraft | null;
  leaveTakenNames: (tasks: TaskItem[]) => (string | null)[];
  sweep: (tasks: TaskItem[]) => TaskDraft[];
  open: (task: TaskItem) => Partial<SeenTask>;
  unsaved: (id: string, kind: TaskDraftKind, shown: TaskEdit) => string | null;
  settle: (id: string) => void;
  fail: (id: string, edit: TaskEdit, base: TaskItem, failure: Failure) => void;
  type: (
    task: TaskItem,
    kind: TaskDraftKind,
    text: string,
    session: Session,
    tasks: TaskItem[],
  ) => void;
  landed: (id: string, job: WriteJob, written: TaskItem) => Partial<TaskEdit>;
  end: (draft: TaskDraft) => string | null;
  dropWhatFailed: (task: Pick<TaskItem, "id" | "uri">) => void;
  dismiss: (task: Pick<TaskItem, "id" | "uri">) => void;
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
    const holderOf = (draft: TaskDraft) =>
      [...held.keys()].find((id) => of(id).some((each) => each.id === draft.id)) ?? null;
    const release = (draft: TaskDraft) => {
      const holder = holderOf(draft);
      if (holder != null) {
        held.set(holder, of(holder).filter(({ id }) => id !== draft.id));
      }
      return holder;
    };
    const end = (draft: TaskDraft) => {
      dropDraft(draft);
      return release(draft);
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
      leaveTakenNames: (tasks) =>
        waiting().flatMap((draft) => {
          const { fields } = draft;
          const there = tasks.find(({ uri }) => uri === fields.uri);
          const holder = holderOf(draft);
          const stays =
            there == null ||
            (holder == null ? isNoteTyped(draft, there, tasks) : there.id === holder);
          if (stays) {
            return [];
          }
          keepDraft({ ...draft, fields: { ...fields, uri: `${fields.uri}#left` } });
          return [release(draft)];
        }),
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
      settle: (id) => of(id).forEach((draft) => put(id, { ...draft, place: "open" })),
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
      type: (task, kind, typed, { draft: shown, write, base }, tasks) => {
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
        const before = old?.fields.base ?? base.text;
        const beside = bornWith({ uri, text: before }, tasks);
        const fields = { folder, uri, fileName, base: before, beside, text };
        const { id = nextDraftId(), failure } = old ?? {};
        put(task.id, { kind, id, place: "open", failure, fields });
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
      dismiss: (task) =>
        every(task).forEach((draft) => put(task.id, { ...draft, place: "closed" })),
      drop: (task) => every(task).forEach(end),
    };
  }, [folder, held]);
}
