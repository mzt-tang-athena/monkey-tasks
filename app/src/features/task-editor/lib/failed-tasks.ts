import { isTaskDraft, type Draft, type TaskDraftKind } from "@/lib/drafts/draft-file";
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

export function draftsOfFailedTasks(drafts: Draft[]): Draft<TaskDraftKind>[] {
  const ofTasks = drafts.filter(isTaskDraft);
  const failed = new Set(
    ofTasks.filter(({ failure }) => failure != null).map(({ fields }) => fields.uri),
  );
  return ofTasks.filter(({ fields }) => failed.has(fields.uri));
}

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
  const sinceRestart = [...new Set(kept.map(({ fields }) => fields.uri))]
    .filter((uri) => !held.has(uri))
    .map((uri) => {
      const mine = kept.filter(({ fields }) => fields.uri === uri);
      const task = notes.find((note) => note.uri === uri) ?? null;
      const typed = mine.find(({ kind }) => kind === "task-name")?.fields.text;
      const name = typed ?? task?.name ?? mine[0].fields.fileName.replace(/\.md$/, "");
      const at = Math.max(...mine.map(({ failure }) => failure?.at ?? 0));
      return { id: task?.id ?? uri, uri, name, at, draft: null, task };
    });
  return [...inEditor, ...sinceRestart];
}
