import { updateProperty } from "@/lib/vault/frontmatter";
import { healDeedKind } from "@/lib/work-note";
import type { TaskItem, WorkData, WorkPatch } from "@/types/task";

/**
 * Apply a frontmatter patch to a note's text, with the same surgical
 * edit the write performs. The fields are set, never flipped.
 */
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

/**
 * Apply a frontmatter patch in memory, with the same surgical edit the
 * write performs. The local text moves with the change, so the next tap
 * builds on this one instead of overwriting it, and the row can render
 * before any file I/O starts.
 *
 * An unreadable note has no frontmatter to edit, so it comes back
 * unchanged; the caller's write would have nothing to anchor to either.
 */
export function applyPatch(task: TaskItem, patch: WorkPatch): TaskItem {
  if (task.data == null) {
    return task;
  }
  const text = applyPatchText(task.text, patch);
  const data: Record<string, unknown> = { ...task.data };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    if (value === null) {
      delete data[key];
    } else {
      data[key] = value;
    }
  }
  return {
    ...task,
    text,
    data: data as WorkData,
  };
}
