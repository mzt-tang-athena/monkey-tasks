import { isTaskDraft, type Draft, type Place, type TaskDraftKind } from "@/lib/drafts/draft-file";
import type { TaskEdit, TaskItem } from "@/types/task";
import { isWorkNote } from "./draft";
import type { EditorState } from "./session";

export type UnsavedTask = {
  id: string;
  uri: string;
  name: string;
  at: number;
  draft: TaskEdit | null;
  neverSent: string | null;
  task: TaskItem | null;
};

export function draftsOfUnsavedTasks(drafts: Draft[]): Draft<TaskDraftKind>[] {
  const ofTasks = drafts.filter(isTaskDraft);
  return ofTasks.filter(({ fields }) => {
    const sameTask = ofTasks.filter((each) => each.fields.uri === fields.uri);
    const isIn = (wanted: Place) => sameTask.some(({ place }) => place === wanted);
    return sameTask.some(({ failure }) => failure != null) || (isIn("hidden") && !isIn("open"));
  });
}

export function unsavedTasks(
  { openId, sessions }: EditorState,
  kept: Draft<TaskDraftKind>[],
  tasks: TaskItem[],
): UnsavedTask[] {
  const notes = tasks.filter(isWorkNote);
  const inEditor = Object.entries(sessions).flatMap(([id, { base, draft, write }]) => {
    if (id === openId || write.kind !== "failed") {
      return [];
    }
    const task = notes.find((note) => note.id === id) ?? null;
    return [{ id, uri: base.uri, name: draft.name, at: write.at, draft, neverSent: null, task }];
  });
  const held = new Set(Object.values(sessions).map(({ base }) => base.uri));
  const sinceRestart = [...new Set(kept.map(({ fields }) => fields.uri))]
    .filter((uri) => !held.has(uri))
    .map((uri) => {
      const mine = kept.filter(({ fields }) => fields.uri === uri);
      const task = notes.find((note) => note.uri === uri) ?? null;
      const sent = mine.find(({ kind }) => kind === "task-name")?.failure?.text;
      const name = sent ?? task?.name ?? mine[0].fields.fileName.replace(/\.md$/, "");
      const hasFailed = mine.some(({ failure }) => failure != null);
      const at = Math.max(...mine.map(({ id, failure }) => failure?.at ?? id));
      const neverSent = hasFailed ? null : mine[0].fields.text.trim();
      return { id: task?.id ?? uri, uri, name, at, draft: null, neverSent, task };
    });
  return [...inEditor, ...sinceRestart];
}
