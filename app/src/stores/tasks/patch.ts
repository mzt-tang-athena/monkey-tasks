import { updateProperty } from "@/lib/vault/frontmatter";
import { healDeedKind } from "@/lib/work-note";
import type { TaskItem, WorkData, WorkPatch } from "@/types/task";
import { optimisticRevision } from "./revision";

/** Apply a frontmatter patch to note text, for the vault store. */
export function applyPatchText(text: string, patch: WorkPatch): string {
  let next = text;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    next = updateProperty(
      next,
      key,
      value as string | string[] | number | null,
    );
  }
  return healDeedKind(next);
}

/** Apply a frontmatter patch to a public row, for the optimistic frame. */
export function applyPatch(task: TaskItem, patch: WorkPatch): TaskItem {
  if (task.data == null) {
    return task;
  }
  let changed = false;
  const data: Record<string, unknown> = { ...task.data };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    if (value === null) {
      if (key in data) {
        delete data[key];
        changed = true;
      }
    } else if (data[key] !== value) {
      data[key] = value;
      changed = true;
    }
  }
  if (!changed) {
    return task;
  }
  const nextData = data as WorkData;
  const title = nextData.title;
  return {
    ...task,
    rev: optimisticRevision(),
    name: typeof title === "string" && title !== "" ? title : task.name,
    data: nextData,
  };
}
