
import type { TaskEdit, TaskItem } from "@/types/task";
import { isWorkNote } from "./draft";
import type { EditorState } from "./session";

export type FailedTask = {
  id: string;
  uri: string;
  name: string;
  at: number;
  draft: TaskEdit;
  task: TaskItem | null;
};

export function failedTasks(
  { openId, sessions }: EditorState,
  tasks: TaskItem[],
): FailedTask[] {
  const notes = tasks.filter(isWorkNote);
  return Object.entries(sessions).flatMap(([id, { base, draft, write }]) => {
    if (id === openId || write.kind !== "failed") {
      return [];
    }
    const task = notes.find((note) => note.id === id) ?? null;
    return [{ id, uri: base.uri, name: draft.name, at: write.at, draft, task }];
  });
}
