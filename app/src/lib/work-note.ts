import {
  parseFrontmatter,
  taskWarnings,
  validateNote,
  workFrontmatter,
  workKinds,
  type WorkKind,
} from "@monkey-tasks/schemas";
import { updateProperty } from "@/lib/vault/frontmatter";
import { keepsRow } from "@/lib/work-rules";
import { formatIssues } from "@/utils/schema-errors";
import type { WorkData } from "@/types/task";

/** One work note after the schema and the kind have had their say. */
export type ParsedWork = {
  /** The note's kind, or null when its `kind` is missing or unknown. */
  kind: WorkKind | null;
  /** The note names the list kind, so it is not a work note at all. */
  list: boolean;
  /** The work data of a kind the app keeps a row for. */
  data: WorkData | null;
  /** The raw properties as written. */
  frontmatter: Record<string, string | string[] | null>;
  body: string;
  errors: string[] | null;
  warnings: string[];
};

/** The bare value of a kind, without the link form. */
export function bareKind(raw: unknown): string | null {
  return typeof raw === "string"
    ? raw.trim().replace(/^\[\[|\]\]$/g, "")
    : null;
}

/** The kind a note names, in either the bare or the link form. */
export function kindOfValues(
  values: Record<string, string | string[] | null>,
): WorkKind | null {
  const bare = bareKind(values.kind);
  return bare != null && (workKinds as readonly string[]).includes(bare)
    ? (bare as WorkKind)
    : null;
}

/**
 * Read one work note through `workFrontmatter`, which picks the schema
 * by `kind`. A kind the rules table shows nowhere parses and carries
 * no data, because the app keeps no row for it. A list note is marked,
 * so the work read can skip it: Dock holds the list notes beside the
 * work.
 */
export function parseWorkNote(fileName: string, text: string): ParsedWork {
  const result = validateNote(fileName, text, workFrontmatter);
  const kind = kindOfValues(result.note.values);
  return {
    kind,
    list: bareKind(result.note.values.kind) === "lists",
    data:
      keepsRow(kind) && result.data != null ? (result.data as WorkData) : null,
    frontmatter: result.note.values,
    body: result.note.body,
    errors: result.errors == null ? null : formatIssues(result.errors.issues),
    warnings: result.data == null ? [] : taskWarnings(result.note.values),
  };
}

export function hasStatus(text: string): boolean {
  return parseFrontmatter("", text).values.status != null;
}

/**
 * The text of a note the 1.4 app rewrote into a task. That app wrote
 * `kind: "[[tasks]]"` onto every deed it ticked or edited, and kept the
 * status. Only a deed has a status, so the shape alone says what the
 * note is, wherever it lives. Keying on the folder would miss a deed
 * the move carried into `Dock/`. The kind goes back and no other line
 * moves. It retires with the last 1.4 install (ADR
 * `20261124-a-deed-shows-on-its-day`, amendment 2026-12-04).
 */
export function healDeedKind(text: string): string {
  const { values } = parseFrontmatter("", text);
  if (kindOfValues(values) !== "tasks" || values.status == null) {
    return text;
  }
  return updateProperty(text, "kind", "[[deeds]]");
}
