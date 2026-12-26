import { addressOf, findBlock, type BlockAddress } from "@/lib/journal/address";
import { bulletText } from "@/lib/journal/bullet";
import {
  bulletsOf,
  diffLines,
  hasFoodTag,
  lineBullets,
  linksIn,
  parseDailyNote,
  sameLines,
  savedBullets,
  bulletLines,
  type EditTarget,
  type JournalBlock,
  type JournalEdit,
} from "./format";

/** Whether a link's name points at a food reference. */
export type FoodCheck = (name: string) => boolean;

const NEVER_FOOD: FoodCheck = () => false;

/**
 * One writing session on the page (ADR 20261127-journal-tap-to-write).
 * A session holds where its text goes and the text so far. The page
 * opens one, saves on Return and on the keyboard going down, and
 * closes. Nothing here touches the vault.
 */
export type EditorState = {
  /** Names one session. A save updates only the session it started in. */
  id: number;
  day?: string;
  target: EditTarget;
  /** The field's text: one bullet per line, no `- `. */
  text: string;
  /**
   * The block's bullets as the last save left them. A save merges the
   * session's changes from here, so a line another app wrote in the
   * same block survives a retry.
   */
  base: string[];
  baseLines?: string[];
  /** A new line whose save failed, so a later save can find it landed. */
  attempt: Attempt | null;
  tried?: BlockAfterFailedSave;
};

export type BlockAfterFailedSave = { at: BlockAddress; base: string[]; baseLines: string[] };

/**
 * The block a failed append tried to write. `prior` counts the blocks
 * with the same time and bullets that the note held before it, so the
 * line is the one that makes another.
 */
export type Attempt = { time: string; lines: string[]; prior: number };

/** The bottom line of a fresh session, its clock still live. */
export function openNew(time: string | null = null, id = 0): EditorState {
  return {
    id,
    target: { kind: "new", time },
    text: "",
    base: [],
    attempt: null,
  };
}

/** A block's bullets as the field shows them. */
export function blockText(block: JournalBlock): string {
  return block.entries.map((entry) => entry.text).join("\n");
}

function blockTarget(blocks: JournalBlock[], ordinal: number): EditTarget | null {
  const at = addressOf(blocks, ordinal);
  return at == null ? null : { kind: "block", at };
}

function sameAddress(a: BlockAddress, b: BlockAddress): boolean {
  const raws = (at: BlockAddress) => [...at.above, at.block, ...at.below].map((block) => block.raw);
  const [left, right] = [raws(a), raws(b)];
  return a.above.length === b.above.length && left.length === right.length && left.every((raw, index) => raw === right[index]);
}

function ordinalOf(at: BlockAddress): number {
  return at.above.length;
}

/** A session that edits a block already on the page. */
export function openBlock(
  blocks: JournalBlock[],
  ordinal: number,
  id = 0,
  day?: string,
): EditorState {
  const target = blockTarget(blocks, ordinal);
  if (target == null) {
    throw new Error(`the page holds no block ${ordinal}`);
  }
  const bullets = blocks[ordinal].entries.map((entry) => entry.text);
  return {
    id,
    day,
    target,
    text: bullets.join("\n"),
    base: bullets,
    attempt: null,
  };
}

/** The caret at the end of one line of the field's text. */
export function caretAtLine(text: string, line: number): number {
  const lines = text.split("\n");
  const wanted = Math.min(Math.max(line, 0), lines.length - 1);
  let at = 0;
  for (let index = 0; index < wanted; index += 1) {
    at += lines[index].length + 1;
  }
  return at + lines[wanted].length;
}

export function caretAtBullet(text: string, block: JournalBlock, bullet: number): number {
  const at = text.split("\n").indexOf(block.entries[bullet]?.text ?? "");
  return caretAtLine(text, at < 0 ? bullet : at);
}

/** The line a caret sits on, counted from 0. */
export function lineAt(text: string, caret: number): number {
  return text.slice(0, Math.max(0, caret)).split("\n").length - 1;
}

/**
 * Whether the field holds typing, as opposed to nothing or the bare `@`
 * that Add types. The `@` waits for a letter, so it never fixes the
 * time and a session that holds only it writes nothing.
 */
export function hasTypedText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed !== "" && trimmed !== "@";
}

/** The first keystroke fixes a new block's time. */
export function typed(
  state: EditorState,
  text: string,
  clock: string,
  day?: string,
): EditorState {
  if (
    state.target.kind === "new" &&
    state.target.time == null &&
    hasTypedText(text)
  ) {
    return { ...state, day, text, target: { kind: "new", time: clock } };
  }
  return { ...state, text };
}

/**
 * A line with `#food` when it links a food reference and lacks the tag.
 * The tag goes on at save time, so a line the operator writes without
 * it still counts in Obsidian's search. A line with no food link keeps
 * its bytes, and a line that already carries the tag is left alone.
 */
export function withFoodTag(
  line: string,
  isFood: FoodCheck = NEVER_FOOD,
): string {
  const trimmed = line.replace(/\s+$/, "");
  if (trimmed === "" || hasFoodTag(trimmed)) {
    return line;
  }
  if (!linksIn(trimmed).some((link) => isFood(link.name))) {
    return line;
  }
  return `${trimmed} #food${line.slice(trimmed.length)}`;
}

/** The bare `@` Add typed on a line of its own is no line at all. */
function withoutIdleMention(line: string): string {
  return line.trim() === "@" ? "" : line;
}

/**
 * The edit this session would save now. Null when there is nothing to
 * write: a new session with no text, or a block that never had a
 * bullet. A block whose bullets all went still returns its edit,
 * because that edit deletes the block.
 */
export function editOf(
  state: EditorState,
  clock: string,
  blocks: JournalBlock[],
  isFood: FoodCheck = NEVER_FOOD,
): JournalEdit | null {
  const tagged = savedForm(state, isFood);
  const lines =
    state.target.kind === "new" ? tagged.map(withoutIdleMention) : tagged;
  const bullets = bulletsOf(lines);
  if (state.target.kind === "new") {
    if (bullets.length === 0) {
      return null;
    }
    return { kind: "append", time: state.target.time ?? clock, lines };
  }
  const { at } = state.target;
  const found = findBlock(blocks, at);
  if (bullets.length === 0 && (found == null || blocks[found].entries.length === 0)) {
    return null;
  }
  return {
    kind: "block",
    at,
    lines,
    from: state.base,
    fromLines: state.baseLines,
  };
}


function copies(
  blocks: JournalBlock[],
  time: string,
  lines: string[],
): number[] {
  return blocks.flatMap((block, ordinal) =>
    block.time === time &&
    sameLines(
      block.entries.map((entry) => entry.text),
      lines,
    )
      ? [ordinal]
      : [],
  );
}

function locateTried(state: EditorState, blocks: JournalBlock[]): EditorState | null {
  const { tried } = state;
  const found = tried == null ? null : findBlock(blocks, tried.at);
  if (tried == null || found == null || blocks[found].raw !== tried.at.block.raw) {
    return null;
  }
  const target = blockTarget(blocks, found);
  return target == null
    ? null
    : { ...state, target, base: tried.base, baseLines: tried.baseLines, tried: undefined };
}

export function lostBlock(state: EditorState, blocks: JournalBlock[]): boolean {
  return state.target.kind === "block" && findBlock(blocks, state.target.at) == null;
}

function savedForm(state: EditorState, isFood: FoodCheck): string[] {
  return state.text.split("\n").map((line) => withFoodTag(line, isFood));
}

export function sameBullets(a: string, b: string): boolean {
  return sameLines(bulletsOf(a.split("\n")), bulletsOf(b.split("\n")));
}

export function untouched(state: EditorState, isFood: FoodCheck = NEVER_FOOD): boolean {
  const held = bulletsOf(state.base);
  return (
    sameLines(bulletsOf(state.text.split("\n")), held) ||
    sameLines(bulletsOf(savedForm(state, isFood)), held)
  );
}

export function withoutDay(state: EditorState): EditorState {
  if (state.target.kind !== "new" || hasTypedText(state.text) || state.attempt != null) {
    return state;
  }
  return { ...state, day: undefined, target: { kind: "new", time: null } };
}

export function asNewBlock(state: EditorState): EditorState {
  if (state.target.kind !== "block") {
    return state;
  }
  return { ...state, target: { kind: "new", time: state.target.at.block.time } };
}

/**
 * The session placed on the note as it is now, before a save plans. A
 * new line whose earlier save failed takes the block that save made, if
 * the note shows one more copy of it than it held before.
 */
export function locate(
  state: EditorState,
  blocks: JournalBlock[],
): EditorState {
  const landedAnyway = locateTried(state, blocks);
  if (landedAnyway != null) {
    return landedAnyway;
  }
  if (state.target.kind === "block") {
    const { at } = state.target;
    const found = findBlock(blocks, at);
    const target = found == null ? null : blockTarget(blocks, found);
    if (target == null || (target.kind === "block" && sameAddress(target.at, at))) {
      return state;
    }
    return { ...state, target };
  }
  const { attempt } = state;
  if (attempt == null) {
    return state;
  }
  const landed = copies(blocks, attempt.time, attempt.lines)[attempt.prior];
  const target = landed == null ? null : blockTarget(blocks, landed);
  if (target == null) {
    return state;
  }
  return {
    ...state,
    target,
    base: attempt.lines,
    baseLines: attempt.lines,
    attempt: null,
  };
}

/**
 * Where the page draws the open field: the block a session edits, or
 * null for the bottom line. A new line has no block to follow, and only
 * a save settles its failed attempt, so a note read never moves it.
 */
export function fieldPlace(
  state: EditorState | null,
  blocks: JournalBlock[],
): number | null {
  if (state == null || state.target.kind !== "block") {
    return null;
  }
  return blockAt(blocks, locate(state, blocks).target);
}

/** The block a session edits, when the page still holds it. */
export function blockAt(
  blocks: JournalBlock[],
  target: EditTarget,
): number | null {
  return target.kind === "block" ? findBlock(blocks, target.at) : null;
}

/**
 * Where an edit landed: an append that wrote made the note's last block,
 * a block edit kept its place, and one that took the block's last bullet
 * leaves the text on a new line with the same time. An edit the note
 * already held stays on the target the session was placed on, so a
 * retry that found its block never moves to another one.
 */
export function landing(
  target: EditTarget,
  edit: JournalEdit,
  text: string,
  blocksBefore: number,
  written: boolean,
): EditTarget {
  const blocks = parseDailyNote(text);
  if (edit.kind === "append") {
    return written ? blockTarget(blocks, blocks.length - 1) ?? target : target;
  }
  if (written && blocks.length < blocksBefore) {
    return { kind: "new", time: edit.at.block.time };
  }
  return target.kind === "block"
    ? blockTarget(blocks, ordinalOf(target.at)) ?? target
    : target;
}

/**
 * The session once the note holds its save: the field's own bullets
 * become the base for the next save, and the field keeps its text. The
 * base holds each bullet as the note reads it, beside the field's line
 * for it, so a typed `- x` and the note's `- - x` keep apart.
 *
 * Another app's lines never enter the field. A save merges the session's
 * changes into the note, so a line another app wrote stays in the note
 * and a key in the field can never delete it. The page shows those lines
 * as rows beside the field instead.
 */
export function settled(
  state: EditorState,
  target: EditTarget,
  edit: JournalEdit,
  text: string,
): EditorState {
  const block =
    target.kind === "block"
      ? parseDailyNote(text)[ordinalOf(target.at)]
      : undefined;
  if (block == null) {
    return { ...state, target, attempt: null, tried: undefined };
  }
  return {
    ...state,
    target,
    base: savedBullets(edit),
    baseLines: bulletLines(edit.lines),
    attempt: null,
    tried: undefined,
  };
}

/** How many times each line appears, for a multiset comparison. */
function counts(lines: string[]): Map<string, number> {
  const seen = new Map<string, number>();
  for (const line of lines) {
    seen.set(line, (seen.get(line) ?? 0) + 1);
  }
  return seen;
}

/**
 * The block's lines the field does not show, in the note's order: another
 * app's lines while a line is open. The page shows them as rows, and a
 * save merges them into the note untouched.
 *
 * Each field line counts as the bullet it stands for. The field's `- x`
 * for the note's `- - x` is that bullet, so it shows once, in the field.
 * A typed `- x` is the bullet `x`, so another app's `- - x` still shows
 * as a row. A base
 * line the field no longer shows is the operator's own edit or delete,
 * so it hides one of the note's lines. Without that, the operator's own
 * line would come back as a row.
 */
export function foreignLines(
  state: EditorState,
  block: JournalBlock,
): string[] {
  const field = counts(
    lineBullets(state.base, state.baseLines, state.text.split("\n")),
  );
  const base = counts(state.base);
  const note = counts(block.entries.map((entry) => entry.text));
  const rows = new Map<string, number>();
  for (const [line, total] of note) {
    const shown = field.get(line) ?? 0;
    const gone = Math.max(0, (base.get(line) ?? 0) - shown);
    rows.set(line, Math.max(0, total - shown - gone));
  }
  return block.entries.flatMap((entry) => {
    const left = rows.get(entry.text) ?? 0;
    if (left === 0) {
      return [];
    }
    rows.set(entry.text, left - 1);
    return [entry.text];
  });
}

export function pruned(
  state: EditorState,
  blocks: JournalBlock[],
): EditorState {
  if (state.target.kind !== "block") {
    return state;
  }
  const lines = state.text.split("\n");
  if (!sameLines(bulletsOf(lines), state.base)) {
    return state;
  }
  const at = blockAt(blocks, locate(state, blocks).target);
  if (at == null) {
    return state;
  }
  const left = counts(
    blocks[at].entries.map((entry) => bulletText(entry.text)),
  );
  const kept = lines.filter((line) => {
    const bullet = bulletText(line);
    if (bullet === "") {
      return true;
    }
    const count = left.get(bullet) ?? 0;
    left.set(bullet, count - 1);
    return count > 0;
  });
  if (kept.length === lines.length) {
    return state;
  }
  return { ...state, text: kept.join("\n"), base: bulletsOf(kept) };
}

/**
 * Where the caret goes when a save replaces the field's text. The
 * operator's own line keeps the caret, so a line that joins above it
 * never moves the caret down onto another line. A caret whose line went
 * stays at its place in the shorter text.
 */
export function caretAfter(before: string, after: string, at: number): number {
  const clamp = Math.min(Math.max(at, 0), after.length);
  // A caret past the text sits on the blank last line when the text ends
  // with one, so it goes to the end of the new text with that line.
  if (at > before.length) {
    return before.endsWith("\n") ? after.length : clamp;
  }
  if (at < 0) {
    return clamp;
  }
  const caret = at;
  const lines = before.split("\n");
  const line = lineAt(before, caret);
  const column = caret - offsetOf(lines, line);
  const next = after.split("\n");
  let was = 0;
  let now = 0;
  for (const op of diffLines(lines, next)) {
    if (op.kind === "insert") {
      now += 1;
      continue;
    }
    if (was === line) {
      if (op.kind === "keep") {
        return offsetOf(next, now) + Math.min(column, next[now].length);
      }
      // The caret's line went. An identical line that stayed keeps it,
      // so a duplicate never sends the caret to another line's edge.
      const same = next.indexOf(lines[line]);
      if (same >= 0) {
        return offsetOf(next, same) + Math.min(column, next[same].length);
      }
      break;
    }
    was += 1;
    if (op.kind === "keep") {
      now += 1;
    }
  }
  return clamp;
}

/** Where one line of a text starts. */
function offsetOf(lines: string[], index: number): number {
  let at = 0;
  for (let line = 0; line < index; line += 1) {
    at += lines[line].length + 1;
  }
  return at;
}

/** One run of text that changed between two texts. */
export type TextEdit = { at: number; deleted: string; inserted: string };

/** The one run that turns `from` into `to`. */
export function editBetween(from: string, to: string): TextEdit {
  let head = 0;
  const limit = Math.min(from.length, to.length);
  while (head < limit && from[head] === to[head]) {
    head += 1;
  }
  let tail = 0;
  const rest = Math.min(from.length - head, to.length - head);
  while (
    tail < rest &&
    from[from.length - 1 - tail] === to[to.length - 1 - tail]
  ) {
    tail += 1;
  }
  return {
    at: head,
    deleted: from.slice(head, from.length - tail),
    inserted: to.slice(head, to.length - tail),
  };
}

/** How many characters an edit adds or removes. */
export function editSize(edit: TextEdit): number {
  return edit.inserted.length + edit.deleted.length;
}

/**
 * An edit applied at the app's caret. A native field can report a change
 * against older text or an older caret, as it does when a tap switches
 * blocks or a pick writes a link. The app maps the operator's key onto
 * the text and the caret it means to show, not onto the stale field.
 */
export function applyEdit(
  text: string,
  caret: number,
  edit: TextEdit,
): { text: string; caret: number } {
  const at = Math.min(Math.max(caret, 0), text.length);
  // A backspace removes the run just before the caret; a forward delete
  // or a selected run removes it at the caret.
  const from =
    edit.deleted !== "" && edit.at < at
      ? Math.max(0, at - edit.deleted.length)
      : at;
  // A run the text does not hold is not here to delete. Another app took
  // that line first, so the key has nothing to do, and writing it back
  // would take a line the field never showed.
  if (edit.deleted !== "" && !text.startsWith(edit.deleted, from)) {
    return { text, caret: at };
  }
  const removed = Math.min(edit.deleted.length, text.length - from);
  return {
    text: text.slice(0, from) + edit.inserted + text.slice(from + removed),
    caret: from + edit.inserted.length,
  };
}

/**
 * The session after a save failed, planned against `note`. A new line
 * goes back to waiting on the bottom line, and keeps what it tried to
 * write, so the next save can find it landed after all. A block edit
 * keeps the block it was placed on, with that block's bullets as the
 * base, so a merge that already showed in the field is not merged a
 * second time.
 */
export function failed(
  state: EditorState,
  target: EditTarget,
  note: string,
  edit: JournalEdit,
  kept: string[] = state.base,
  landed?: EditTarget,
): EditorState {
  const blocks = parseDailyNote(note);
  if (edit.kind === "append") {
    const lines = bulletsOf(edit.lines);
    return {
      ...state,
      target: { kind: "new", time: edit.time },
      base: [],
      baseLines: [],
      attempt: {
        time: edit.time,
        lines,
        prior: copies(blocks, edit.time, lines).length,
      },
    };
  }
  // The field kept its text, so its base is the one it had before the
  // failed save. A note that gained a line must not put that line in the
  // base, or the next save would read it as deleted.
  return {
    ...state,
    target,
    base: kept,
    baseLines: edit.fromLines ?? kept,
    tried:
      landed?.kind === "block"
        ? { at: landed.at, base: savedBullets(edit), baseLines: bulletLines(edit.lines) }
        : undefined,
  };
}
