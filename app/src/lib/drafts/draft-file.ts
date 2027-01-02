import { deleteJson, listJson, readJson, writeJson } from "@/lib/alerts/json-store";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import type { SeenNote } from "@/lib/same-note";
import type { CaptureTarget } from "@/types/task";
import { parseStoredDate } from "@/utils/dates";

export type CaptureFields = {
  text: string;
  references: string[];
  target: CaptureTarget | null;
  day: string | null;
  sentAt?: number;
};
export type NoteFields = { title: string; body: string; sentAt?: number };
export type EditFields = {
  folder: string | null;
  uri: string;
  fileName: string;
  base: string;
  text: string;
};
export type TaskTextFields = EditFields & { beside: SeenNote[] };

type FieldsByKind = {
  "capture-lists": CaptureFields;
  "capture-planner": CaptureFields;
  "new-note": NoteFields;
  "task-name": TaskTextFields;
  "task-note": TaskTextFields;
  "inbox-note": EditFields;
};
export type DraftKind = keyof FieldsByKind;
export type CaptureKind = "capture-lists" | "capture-planner";
export type TaskDraftKind = "task-name" | "task-note";
export type DraftFields<K extends DraftKind> = FieldsByKind[K];
export type Failure = { at: number; message: string; text?: string };
export type Place = "open" | "hidden" | "closed" | "sent";
export type Draft<K extends DraftKind = DraftKind> = {
  kind: K;
  id: number;
  place: Place;
  failure?: Failure;
  fields: FieldsByKind[K];
};

const PREFIX = "monkey-tasks-draft-";

let lastId = 0;

export function nextDraftId(): number {
  lastId = Math.max(lastId + 1, Date.now());
  return lastId;
}

export function failureOf(error: unknown): Failure {
  return { at: nextDraftId(), message: error instanceof Error ? error.message : String(error) };
}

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

function parseSentAt({ sentAt }: Raw): { sentAt?: number } {
  return typeof sentAt === "number" ? { sentAt } : {};
}

function parseCapture(raw: Raw): CaptureFields | null {
  const { text, references, target, day } = raw;
  if (typeof text !== "string") {
    return null;
  }
  const names = Array.isArray(references) ? references : [];
  return {
    text,
    references: names.filter((name): name is string => typeof name === "string"),
    target: parseTarget(target),
    day: parseDay(day),
    ...parseSentAt(raw),
  };
}

function parseNote(raw: Raw): NoteFields | null {
  const { title, body } = raw;
  if (typeof title !== "string" && typeof body !== "string") {
    return null;
  }
  return {
    title: typeof title === "string" ? title : "",
    body: typeof body === "string" ? body : "",
    ...parseSentAt(raw),
  };
}

function parseEdit({ folder, uri, fileName, base, text }: Raw): EditFields | null {
  if (typeof uri !== "string" || typeof text !== "string") {
    return null;
  }
  return {
    folder: typeof folder === "string" ? folder : null,
    uri,
    fileName: typeof fileName === "string" ? fileName : "",
    base: typeof base === "string" ? base : "",
    text,
  };
}

function isSeenNote(value: unknown): value is SeenNote {
  const { uri, text } = rawOf(value);
  return typeof uri === "string" && typeof text === "string";
}

function parseTaskText(raw: Raw): TaskTextFields | null {
  const fields = parseEdit(raw);
  const beside = Array.isArray(raw.beside) ? raw.beside.filter(isSeenNote) : [];
  return fields == null ? null : { ...fields, beside };
}

const PARSERS: { [K in DraftKind]: (raw: Raw) => FieldsByKind[K] | null } = {
  "capture-lists": parseCapture,
  "capture-planner": parseCapture,
  "new-note": parseNote,
  "task-name": parseTaskText,
  "task-note": parseTaskText,
  "inbox-note": parseEdit,
};

function parsePlace({ place, open }: Raw): Place {
  if (place === "open" || place === "hidden" || place === "closed" || place === "sent") {
    return place;
  }
  return open === true ? "open" : "hidden";
}

function parseDraft(value: unknown): Draft | null {
  const raw = rawOf(value);
  const { kind, id, failure, fields } = raw;
  if (!isKind(kind) || typeof id !== "number") {
    return null;
  }
  const parsed = PARSERS[kind](rawOf(fields));
  return parsed == null
    ? null
    : { kind, id, place: parsePlace(raw), ...parseFailure(failure), fields: parsed };
}

function parseFailure(value: unknown): Pick<Draft, "failure"> {
  const { at, message, text } = rawOf(value);
  return typeof at === "number" && typeof message === "string"
    ? { failure: { at, message, ...(typeof text === "string" ? { text } : {}) } }
    : {};
}

export function holdsWhatFailed({ failure, fields }: Draft<TaskDraftKind | "inbox-note">): boolean {
  return failure?.text == null || failure.text === fields.text;
}

export function isTaskDraft(draft: Draft): draft is Draft<TaskDraftKind> {
  return draft.kind === "task-name" || draft.kind === "task-note";
}

function isKind(value: unknown): value is DraftKind {
  return typeof value === "string" && Object.hasOwn(PARSERS, value);
}
