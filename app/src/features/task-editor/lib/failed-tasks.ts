import type { Draft, TaskDraftKind } from "@/lib/drafts/draft-file";
import type { TaskEdit, TaskItem } from "@/types/task";
import { isWorkNote } from "./draft";
import type { EditorState } from "./session";

export type FailedTask = {
  id: string;
  uri: string;
  name: string;
  at: number;
  draft: TaskEdit | null;
  task: TaskItem | null;
};

export function failedTasks(
  { openId, sessions }: EditorState,
  kept: Draft<TaskDraftKind>[],
  tasks: TaskItem[],
): FailedTask[] {
  const notes = tasks.filter(isWorkNote);
  const inEditor = Object.entries(sessions).flatMap(([id, { base, draft, write }]) => {
    if (id === openId || write.kind !== "failed") {
      return [];
    }
    const task = notes.find((note) => note.id === id) ?? null;
    return [{ id, uri: base.uri, name: draft.name, at: write.at, draft, task }];
  });
  const held = new Set(Object.values(sessions).map(({ base }) => base.uri));
  const sinceRestart = kept
    .filter(({ fields: { uri } }) => !held.has(uri))
    .filter(({ fields: { uri } }, at, all) => at === all.findIndex((each) => each.fields.uri === uri))
    .map(({ kind, id: draftId, failure, fields: { uri, fileName, text } }) => {
      const task = notes.find((note) => note.uri === uri) ?? null;
      const name = kind === "task-name" ? text : (task?.name ?? fileName.replace(/\.md$/, ""));
      return { id: task?.id ?? uri, uri, name, at: failure?.at ?? draftId, draft: null, task };
    });
  return [...inEditor, ...sinceRestart];
}
