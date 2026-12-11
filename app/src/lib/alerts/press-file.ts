import type { AlertAction } from "./actions";
import { deleteJson, listJson, readJson, writeJson } from "./json-store";

/** One press on a reminder, as the app keeps it. */
export type Press = {
  uri: string;
  /** The alarm minute the pressed ring belongs to. */
  base?: number;
  action: AlertAction;
  /** The task's name, for a failure notice. */
  name: string;
  /** Names the press, so a repeat of it does nothing. */
  key: string;
  /** The press's time, so a replay names the same next note. */
  at: number;
};

/**
 * One press's file. The press is waiting until its write and its
 * alarms land; then it is landed, and the file stays a while so a
 * replay of the same press adds nothing.
 */
type KeptPress = {
  press: Press;
  state: "waiting" | "landed";
  landedAt?: number;
};

/** How long a landed press keeps its file. */
export const PRESS_KEEP_MS = 6 * 60 * 60_000;

const PREFIX = "monkey-tasks-press-";

/** A file name for one key: the same key always names the same file. */
export function pressFileName(key: string): string {
  return `${PREFIX}${fingerprint(key)}.json`;
}

/**
 * Two FNV-1a passes over the key, so a name stays short and a
 * document provider takes it. A key carries a whole uri, too long
 * and too full of punctuation for a file name.
 */
function fingerprint(key: string): string {
  let first = 0x811c9dc5;
  let second = 0x01000193;
  for (let index = 0; index < key.length; index += 1) {
    const code = key.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return (
    (first >>> 0).toString(16).padStart(8, "0") +
    (second >>> 0).toString(16).padStart(8, "0")
  );
}

function parseAction(value: unknown): AlertAction | null {
  if (value == null || typeof value !== "object") {
    return null;
  }
  const action = value as { kind?: unknown; target?: unknown };
  if (action.kind === "done" || action.kind === "drop") {
    return { kind: action.kind };
  }
  if (action.kind === "reschedule" && typeof action.target === "string") {
    return { kind: "reschedule", target: action.target };
  }
  return null;
}

function parsePress(value: unknown): Press | null {
  if (value == null || typeof value !== "object") {
    return null;
  }
  const entry = value as Partial<Press>;
  const action = parseAction(entry.action);
  if (
    action == null ||
    typeof entry.uri !== "string" ||
    typeof entry.name !== "string" ||
    typeof entry.key !== "string" ||
    typeof entry.at !== "number" ||
    (entry.base != null && typeof entry.base !== "number")
  ) {
    return null;
  }
  return {
    uri: entry.uri,
    base: entry.base ?? undefined,
    action,
    name: entry.name,
    key: entry.key,
    at: entry.at,
  };
}

function parseKept(value: unknown): KeptPress | null {
  if (value == null || typeof value !== "object") {
    return null;
  }
  const kept = value as { press?: unknown; state?: unknown; landedAt?: unknown };
  const press = parsePress(kept.press);
  if (press == null) {
    return null;
  }
  if (kept.state === "waiting") {
    return { press, state: "waiting" };
  }
  if (kept.state === "landed" && typeof kept.landedAt === "number") {
    return { press, state: "landed", landedAt: kept.landedAt };
  }
  return null;
}

/**
 * Keep a press until it lands. False means the key already has a file,
 * so this delivery adds nothing. True means the press should run, even
 * when the file could not be written: a full disk must not eat the tap,
 * and a write states its end state, so a repeat still acts once.
 */
export function keepPress(press: Press, now: number = Date.now()): boolean {
  const name = pressFileName(press.key);
  const raw = readJson(name, name);
  if (raw != null) {
    const kept = parseKept(raw);
    const freshLanded =
      kept?.state === "landed" &&
      kept.landedAt != null &&
      now - kept.landedAt <= PRESS_KEEP_MS;
    if (kept?.state === "waiting" || freshLanded) {
      return false;
    }
    deleteJson(name, name);
  }
  // A full disk must not eat the tap: the press runs without a file,
  // and a write states its end state, so a repeat still acts once.
  writeJson(name, name, { press, state: "waiting" } satisfies KeptPress);
  return true;
}

/**
 * Every press still waiting, and a cleanup of the rest: a landed press
 * past its keep goes, and a file that does not read as a press goes.
 */
export function listWaiting(now: number = Date.now()): Press[] {
  const waiting: Press[] = [];
  for (const name of listJson(PREFIX)) {
    const kept = parseKept(readJson(name, name));
    if (kept == null) {
      deleteJson(name, name);
      continue;
    }
    if (kept.state === "landed") {
      if (kept.landedAt != null && now - kept.landedAt <= PRESS_KEEP_MS) {
        continue;
      }
      deleteJson(name, name);
      continue;
    }
    waiting.push(kept.press);
  }
  return waiting;
}

/** Record that a press's write and alarms have landed. */
export function markPressLanded(press: Press, now: number = Date.now()): void {
  writeJson(pressFileName(press.key), pressFileName(press.key), {
    press,
    state: "landed",
    landedAt: now,
  } satisfies KeptPress);
}

/** Drop a press that failed, so the same button acts again. */
export function forgetPress(key: string): void {
  const name = pressFileName(key);
  deleteJson(name, name);
}
