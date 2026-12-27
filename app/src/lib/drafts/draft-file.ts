import { deleteJson, listJson, readJson, writeJson } from "@/lib/alerts/json-store";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import type { CaptureTarget } from "@/types/task";
import { parseStoredDate } from "@/utils/dates";

export type CaptureFields = {
  text: string;
  references: string[];
  target: CaptureTarget | null;
  day: string | null;
};
export type NoteFields = { title: string; body: string };

type FieldsByKind = {
  "capture-lists": CaptureFields;
  "capture-planner": CaptureFields;
  "new-note": NoteFields;
};
export type DraftKind = keyof FieldsByKind;
export type CaptureKind = "capture-lists" | "capture-planner";
export type DraftFields<K extends DraftKind> = FieldsByKind[K];
export type Draft<K extends DraftKind = DraftKind> = {
  kind: K;
  id: number;
  open: boolean;
  fields: FieldsByKind[K];
};

const PREFIX = "monkey-tasks-draft-";

function fileOf({ kind, id }: Pick<Draft, "kind" | "id">): string {
  return `${PREFIX}${kind}-${id}.json`;
}

export function keepDraft(draft: Draft): boolean {
  const name = fileOf(draft);
  return writeJson(name, name, draft);
}

export function dropDraft(draft: Pick<Draft, "kind" | "id">): void {
  const name = fileOf(draft);
  deleteJson(name, name);
}

export function keptDrafts(): Draft[] {
  return listJson(PREFIX)
    .flatMap((name) => {
      const draft = parseDraft(readJson(name, name));
      if (draft == null) {
        recordBreadcrumb("read", `draft unreadable ${name}`);
        return [];
      }
      return [draft];
    })
    .sort((a, b) => b.id - a.id);
}

type Raw = Record<string, unknown>;

function rawOf(value: unknown): Raw {
  return value != null && typeof value === "object" ? (value as Raw) : {};
}

function parseTarget(value: unknown): CaptureTarget | null {
  const { kind, name } = rawOf(value);
  if (kind === "main" || kind === "today" || kind === "board") {
    return { kind };
  }
  return kind === "list" && typeof name === "string" ? { kind, name } : null;
}

function parseDay(value: unknown): string | null {
  const day = typeof value === "string" ? parseStoredDate(value) : null;
  return day == null || day.hasTime ? null : (value as string);
}

function parseCapture({ text, references, target, day }: Raw): CaptureFields | null {
  if (typeof text !== "string") {
    return null;
  }
  const names = Array.isArray(references) ? references : [];
  return {
    text,
    references: names.filter((name): name is string => typeof name === "string"),
    target: parseTarget(target),
    day: parseDay(day),
  };
}

function parseNote({ title, body }: Raw): NoteFields | null {
  if (typeof title !== "string" && typeof body !== "string") {
    return null;
  }
  return {
    title: typeof title === "string" ? title : "",
    body: typeof body === "string" ? body : "",
  };
}

const PARSERS: { [K in DraftKind]: (raw: Raw) => FieldsByKind[K] | null } = {
  "capture-lists": parseCapture,
  "capture-planner": parseCapture,
  "new-note": parseNote,
};

function parseDraft(value: unknown): Draft | null {
  const { kind, id, open, fields } = rawOf(value);
  if (!isKind(kind) || typeof id !== "number") {
    return null;
  }
  const parsed = PARSERS[kind](rawOf(fields));
  return parsed == null ? null : { kind, id, open: open === true, fields: parsed };
}

function isKind(value: unknown): value is DraftKind {
  return typeof value === "string" && Object.hasOwn(PARSERS, value);
}
