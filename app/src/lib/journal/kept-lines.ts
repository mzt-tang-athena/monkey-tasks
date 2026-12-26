import { deleteJson, listJson, readJson, writeJson } from "@/lib/alerts/json-store";
import { recordBreadcrumb } from "@/lib/breadcrumbs";
import type { BlockAddress, BlockKey } from "./address";
import type { EditTarget } from "./format";
import type { Attempt, BlockAfterFailedSave, EditorState } from "./writing";

export type KeptLine = EditorState & { day: string };
type StoredLine = { root: string; line: KeptLine };

const PREFIX = "monkey-tasks-journal-line-";

function lineFile(id: number): string {
  return `${PREFIX}${id}.json`;
}

export function keepLine(root: string, line: KeptLine): boolean {
  const name = lineFile(line.id);
  return writeJson(name, name, { root, line } satisfies StoredLine);
}

export function dropLine(id: number): void {
  const name = lineFile(id);
  deleteJson(name, name);
}

export function hasKeptLines(): boolean {
  return listJson(PREFIX).length > 0;
}

export function keptLines(root: string): KeptLine[] {
  return listJson(PREFIX)
    .flatMap((name) => {
      const stored = parseStored(readJson(name, name));
      if (stored == null) {
        recordBreadcrumb("read", `kept line unreadable ${name}`);
        return [];
      }
      return stored.root === root ? [stored.line] : [];
    })
    .sort((a, b) => a.id - b.id);
}

type Fields<T> = { [Key in keyof T]?: unknown };

function fieldsOf<T>(value: unknown): Fields<T> | null {
  return value != null && typeof value === "object" ? (value as Fields<T>) : null;
}

function parseList<T>(value: unknown, parse: (entry: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const entries = value.map(parse);
  return entries.every((entry) => entry != null) ? (entries as T[]) : null;
}

function parseText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseKey(value: unknown): BlockKey | null {
  const key = fieldsOf<BlockKey>(value);
  return typeof key?.time === "string" && typeof key.raw === "string"
    ? { time: key.time, raw: key.raw }
    : null;
}

function parseAddress(value: unknown): BlockAddress | null {
  const at = fieldsOf<BlockAddress>(value);
  const above = parseList(at?.above, parseKey);
  const block = parseKey(at?.block);
  const below = parseList(at?.below, parseKey);
  return above == null || block == null || below == null ? null : { above, block, below };
}

function parseTarget(value: unknown): EditTarget | null {
  const target = fieldsOf<{ kind: string; time: string; at: BlockAddress }>(value);
  if (target?.kind === "new") {
    return typeof target.time === "string" || target.time === null
      ? { kind: "new", time: target.time }
      : null;
  }
  const at = target?.kind === "block" ? parseAddress(target.at) : null;
  return at == null ? null : { kind: "block", at };
}

function parseAttempt(value: unknown): Attempt | null {
  const attempt = fieldsOf<Attempt>(value);
  const lines = parseList(attempt?.lines, parseText);
  return typeof attempt?.time === "string" && lines != null && typeof attempt.prior === "number"
    ? { time: attempt.time, lines, prior: attempt.prior }
    : null;
}

function parseTried(value: unknown): BlockAfterFailedSave | null {
  const tried = fieldsOf<BlockAfterFailedSave>(value);
  const at = parseAddress(tried?.at);
  const base = parseList(tried?.base, parseText);
  const baseLines = parseList(tried?.baseLines, parseText);
  return at == null || base == null || baseLines == null
    ? null
    : { at, base, baseLines, readBack: parseReadBack(tried?.readBack) };
}

function parseReadBack(value: unknown): BlockAfterFailedSave["readBack"] {
  return value === "landed" || value === "missing" ? value : undefined;
}

function parseLine(value: unknown): KeptLine | null {
  const line = fieldsOf<KeptLine>(value);
  const target = parseTarget(line?.target);
  const base = parseList(line?.base, parseText);
  const baseLines = line?.baseLines == null ? undefined : parseList(line.baseLines, parseText);
  const attempt = line?.attempt == null ? undefined : parseAttempt(line.attempt);
  const tried = line?.tried == null ? undefined : parseTried(line.tried);
  if (
    typeof line?.id !== "number" ||
    typeof line.day !== "string" ||
    typeof line.text !== "string" ||
    target == null ||
    base == null ||
    baseLines === null ||
    attempt === null ||
    tried === null
  ) {
    return null;
  }
  return { id: line.id, day: line.day, text: line.text, target, base, baseLines, attempt: attempt ?? null, tried };
}

function parseStored(value: unknown): StoredLine | null {
  const stored = fieldsOf<StoredLine>(value);
  const line = parseLine(stored?.line);
  return typeof stored?.root === "string" && line != null ? { root: stored.root, line } : null;
}
