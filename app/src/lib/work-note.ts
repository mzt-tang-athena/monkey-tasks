import {
  taskWarnings,
  validateNote,
  workFrontmatter,
  workKinds,
  type WorkKind,
} from "@monkey-tasks/schemas";
import { WORK_RULES } from "@/lib/work-rules";
import { formatIssues } from "@/utils/schema-errors";
import type { WorkData } from "@/types/task";

/** One work note after the schema and the kind have had their say. */
export type ParsedWork = {
  /** The note's kind, or null when its `kind` is missing or unknown. */
  kind: WorkKind | null;
  /** The owed work data: tasks and deeds only. */
  data: WorkData | null;
  body: string;
  errors: string[] | null;
  warnings: string[];
};

/** The kind a note names, in either the bare or the link form. */
export function kindOfValues(
  values: Record<string, string | string[] | null>,
): WorkKind | null {
  const raw = values.kind;
  if (typeof raw !== "string") {
    return null;
  }
  const bare = raw.trim().replace(/^\[\[|\]\]$/g, "");
  return (workKinds as readonly string[]).includes(bare)
    ? (bare as WorkKind)
    : null;
}

/**
 * Read one work note through `workFrontmatter`, which picks the schema
 * by `kind`. A quest or a series parses and carries no data, because
 * the app does not keep a row for it yet.
 */
export function parseWorkNote(fileName: string, text: string): ParsedWork {
  const result = validateNote(fileName, text, workFrontmatter);
  const kind = kindOfValues(result.note.values);
  const owed = kind == null || WORK_RULES[kind].owed;
  return {
    kind,
    data: owed && result.data != null ? (result.data as WorkData) : null,
    body: result.note.body,
    errors: result.errors == null ? null : formatIssues(result.errors.issues),
    warnings: result.data == null ? [] : taskWarnings(result.note.values),
  };
}
