import {
  addressOf,
  findBlock,
  blocksInPlaceOf,
  copiesLeftOf,
  copiesOf,
  findUnchanged,
  linesBeside,
  remap,
  type BlockAddress,
  type BlockKey,
} from "@/lib/journal/address";
import { bulletText, readsAs } from "@/lib/journal/bullet";
import {
  bulletsOf,
  diffLines,
  hasFoodTag,
  journalPage,
  lineBullets,
  linksIn,
  parseDailyNote,
  planEdit,
  sameLines,
  savedBullets,
  bulletLines,
  type EditTarget,
  type JournalBlock,
  type JournalEdit,
  type JournalPage,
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
  root?: string;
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
  strayed?: boolean;
};

export type BlockAfterFailedSave = {
  at: BlockAddress;
  base: string[];
  baseLines: string[];
  readBack?: "landed" | "missing";
};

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

export function hasUnsavedText(
  state: EditorState,
  isFood: FoodCheck = NEVER_FOOD,
  isWaiting = false,
): boolean {
  const isNew = state.target.kind === "new";
  const lines = state.text.split("\n");
  const holdsText = bulletsOf(isNew ? lines.map(withoutIdleMention) : lines).length > 0;
  return holdsText && (isNew || isWaiting || hasFailedTry(state) || !untouched(state, isFood));
}

export function isDeletion({ target, text }: EditorState): boolean {
  return target.kind === "block" && bulletsOf(text.split("\n")).length === 0;
}

export function againstTheNote(
  state: EditorState,
  blocks: JournalBlock[],
  isFood: FoodCheck = NEVER_FOOD,
): { missing: string[]; undeleted: string[]; holdsTheText: boolean } {
  const { target, base, tried } = state;
  const tag = (line: string) => withFoodTag(line, isFood);
  const asked = bulletsOf(savedForm(state, isFood));
  const known = [base, tried?.base ?? []].map((lines) => counts(lines.map(tag)));
  const mostKnown = (line: string) => Math.max(...known.map((lines) => lines.get(line) ?? 0));
  const held = (line: string) =>
    target.kind === "block" && mostKnown(line) > 0 ? copiesLeftOf(line, target.at, blocks, tag) : 0;
  const askedCopies = counts(asked);
  const missing = [...askedCopies].flatMap(([line, copies]) =>
    new Array<string>(Math.max(0, copies - held(line))).fill(line),
  );
  const undeleted = [...new Set([...base, ...(tried?.base ?? [])])].filter((line) => {
    const wanted = askedCopies.get(tag(line)) ?? 0;
    return mostKnown(tag(line)) > wanted && held(tag(line)) > wanted;
  });
  const isInOrder = ({ entries }: JournalBlock) =>
    entries.reduce((at, { text }) => (tag(text) === asked[at] ? at + 1 : at), 0) === asked.length;
  return {
    missing,
    undeleted,
    holdsTheText: missing.length === 0 && (asked.length === 0 || blocks.some(isInOrder)),
  };
}

type Reads = (line: string) => string;

function takenOut(before: string[], after: string[], reads: Reads): string[] {
  const swaps = [{ gone: [] as string[], typed: 0 }];
  for (const op of diffLines(before.map(reads), after.map(reads))) {
    const swap = swaps[swaps.length - 1];
    if (op.kind === "delete") {
      swap.gone.push(before[op.at]);
    } else if (op.kind === "insert") {
      swap.typed += 1;
    } else {
      swaps.push({ gone: [], typed: 0 });
    }
  }
  return swaps.flatMap(({ gone, typed }) => (gone.length > typed ? gone : []));
}

function linesOf(block: JournalBlock): string[] {
  return block.entries.map((entry) => entry.text);
}

function eraseOf(state: EditorState, blocks: JournalBlock[], isFood: FoodCheck) {
  const reads: Reads = (line) => readsAs(withFoodTag(line, isFood));
  const { target } = state.tried?.readBack === "landed" ? locate(state, blocks) : state;
  const asked = bulletsOf(state.text.split("\n"));
  const wanted = counts(asked.map(reads));
  const standsIn = (line: string, held: string[]) =>
    (counts(held.map(reads)).get(reads(line)) ?? 0) > (wanted.get(reads(line)) ?? 0);
  const erasedFrom = (lines: string[]) =>
    takenOut(lines, asked, reads).filter((line) => standsIn(line, lines));
  const landed = state.tried?.readBack === "landed" ? state.tried.base : [];
  const from = erasedFrom(landed).length > 0 ? landed : state.base;
  return { target, from, asked, erased: erasedFrom(from), reads, standsIn };
}

export type LastSeen = { at: BlockAddress; lines: string[] };

export function lastSeen(
  state: EditorState,
  note: string,
  isFood: FoodCheck = NEVER_FOOD,
): LastSeen | null {
  const blocks = parseDailyNote(note);
  const { target, erased, standsIn } = eraseOf(state, blocks, isFood);
  if (target.kind !== "block" || erased.length === 0) {
    return null;
  }
  const { at } = target;
  const holdsThem = (ordinal: number) =>
    erased.every((line) => standsIn(line, linesOf(blocks[ordinal])));
  const isNeighbour = (ordinal: number) =>
    [...at.above, ...at.below].some(({ raw }) => raw === blocks[ordinal].raw);
  const ordinal = blocks.findIndex((_block, other) => holdsThem(other) && !isNeighbour(other));
  const now = addressOf(blocks, ordinal);
  return now == null ? null : { at: now, lines: linesOf(blocks[ordinal]) };
}

export type Rewording = { from: string; to: string };

export function rewordingsOf(
  state: EditorState,
  blocks: JournalBlock[],
  isFood: FoodCheck = NEVER_FOOD,
  seen?: LastSeen,
): Rewording[] {
  const { target, from, asked, erased, reads, standsIn } = eraseOf(state, blocks, isFood);
  if (target.kind !== "block" || erased.length === 0) {
    return [];
  }
  const { at, lines } = seen ?? { at: target.at, lines: from };
  const known = [...lines, ...asked, ...(state.tried?.base ?? [])];
  const newIn = (held: string[], old: string[]) => {
    const isOld = new Set(old.map(reads));
    return held.filter((line) => !isOld.has(reads(line)));
  };
  const places = blocksInPlaceOf(at, blocks).map((ordinal) => linesOf(blocks[ordinal]));
  const inItsPlace = newIn(places.flat(), known);
  const elsewhere = newIn(blocks.flatMap(linesOf), [...known, ...linesBeside(at)]);
  const gone = [...new Set(erased)].filter((line) => !places.some((held) => standsIn(line, held)));
  const pairs = new Map<string, string>();
  const isFree = (line: string) => ![...pairs.values()].includes(line);
  for (const line of gone) {
    const sharesWords = (other: string) => other.includes(line) || line.includes(other);
    const to = [...inItsPlace, ...elsewhere].filter(isFree).find(sharesWords);
    if (to != null) {
      pairs.set(line, to);
    }
  }
  for (const line of gone.filter((other) => !pairs.has(other))) {
    const to = inItsPlace.find(isFree);
    if (to != null) {
      pairs.set(line, to);
    }
  }
  return gone.flatMap((line) => {
    const to = pairs.get(line);
    return to == null ? [] : [{ from: line, to }];
  });
}

export type Standing =
  | { kind: "done" }
  | { kind: "undeleted"; line: string }
  | { kind: "unsure" }
  | { kind: "unsaved" };

export function standingOf(
  state: EditorState,
  note: string,
  isFood: FoodCheck = NEVER_FOOD,
  retrying = false,
): Standing {
  const blocks = parseDailyNote(note);
  const placed = locate(state, blocks);
  const { missing, undeleted, holdsTheText } = againstTheNote(placed, blocks, isFood);
  const isLost = lostBlock(placed, blocks);
  const edit = isLost ? null : editOf(placed, "", blocks, isFood);
  const writesNothing = !isLost && (edit == null || planEdit(note, edit).outcome === "unchanged");
  const isHeld = writesNothing && placed.target.kind === "block" && missing.length === 0;
  if (!retrying && !isHeld && mayHaveLanded(state, placed, blocks)) {
    return { kind: "unsure" };
  }
  if (!isLost) {
    return { kind: writesNothing ? "done" : "unsaved" };
  }
  if (!holdsTheText) {
    return { kind: "unsaved" };
  }
  if (undeleted.length > 0) {
    return { kind: "undeleted", line: undeleted[0] };
  }
  const mayBeMissing = blocks.length === 0 && hadOtherBlocks(placed);
  return { kind: !retrying && mayBeMissing ? "unsure" : "done" };
}

function hadOtherBlocks({ target }: EditorState): boolean {
  return target.kind === "block" && target.at.above.length + target.at.below.length > 0;
}

export function answered(state: EditorState): EditorState {
  const base = bulletsOf(state.text.split("\n"));
  return { ...state, base, baseLines: undefined, attempt: null, tried: undefined, strayed: undefined };
}

export function withFoodTags(state: EditorState, isFood: FoodCheck): EditorState {
  return { ...state, text: savedForm(state, isFood).join("\n") };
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

function onWrittenBlock(
  state: EditorState,
  blocks: JournalBlock[],
  ordinal: number | null | undefined,
): EditorState | null {
  const target = ordinal == null ? null : blockTarget(blocks, ordinal);
  if (target == null) {
    return null;
  }
  const { attempt, tried } = state;
  const base = tried?.base ?? attempt?.lines ?? state.base;
  return {
    ...state,
    target,
    base,
    baseLines: tried?.baseLines ?? base,
    attempt: null,
    tried: undefined,
  };
}

function onLandedBlock(
  state: EditorState,
  tried: BlockAfterFailedSave,
  blocks: JournalBlock[],
): EditorState {
  return {
    ...state,
    target: blockTarget(blocks, findBlock(blocks, tried.at) ?? -1) ?? { kind: "block", at: tried.at },
    base: tried.base,
    baseLines: tried.baseLines,
    attempt: null,
    tried: undefined,
  };
}

function isUnanswered({ tried }: EditorState): boolean {
  return tried != null && tried.readBack == null;
}

function showsTheSave({ base, tried }: EditorState, at: BlockAddress, blocks: JournalBlock[]): boolean {
  if (tried == null) {
    return false;
  }
  const { above, block, below } = tried.at;
  const onlyAdds = base.every((line) => tried.base.includes(line));
  const madeOneMore = copiesOf(blocks, block) > copiesOf([...above, ...below], block);
  return madeOneMore && (onlyAdds || findUnchanged(blocks, at) == null);
}

export function takesALineOut(before: string, after: string): boolean {
  const linesOf = (text: string) =>
    parseDailyNote(text).flatMap((block) => block.entries.map((entry) => entry.text));
  const left = counts(linesOf(after));
  return [...counts(linesOf(before))].some(([line, count]) => (left.get(line) ?? 0) < count);
}

export function mayUndoAnotherWriter(
  { target, tried, strayed }: EditorState,
  placed: EditorState,
  blocks: JournalBlock[],
): boolean {
  if (placed.target.kind !== "block") {
    return false;
  }
  const remembered =
    target.kind === "block" && (tried == null || tried.readBack === "missing") ? target.at : tried?.at;
  return (
    strayed === true ||
    remembered == null ||
    findUnchanged(blocks, remembered) !== findBlock(blocks, placed.target.at)
  );
}

function holdsBlock(blocks: JournalBlock[], at: BlockAddress): boolean {
  const found = findBlock(blocks, at);
  return found != null && blocks[found].raw === at.block.raw;
}

function locateEdit(
  state: EditorState,
  at: BlockAddress,
  blocks: JournalBlock[],
): EditorState {
  const { tried } = state;
  if (tried != null && (tried.readBack === "landed" || (isUnanswered(state) && showsTheSave(state, at, blocks)))) {
    return onLandedBlock(state, tried, blocks);
  }
  const found = findBlock(blocks, at);
  if (tried != null && !holdsBlock(blocks, at)) {
    const landed =
      holdsBlock(blocks, tried.at) || found == null
        ? onWrittenBlock(state, blocks, findBlock(blocks, tried.at))
        : null;
    if (landed != null) {
      return landed;
    }
  }
  const target = found == null ? null : blockTarget(blocks, found);
  if (target == null || (target.kind === "block" && sameAddress(target.at, at))) {
    return state;
  }
  return { ...state, target };
}

function holdsLines(block: BlockKey, lines: string[]): boolean {
  const left = counts(block.raw.split("\n").slice(1).map((line) => line.slice(2)));
  return [...counts(lines)].every(([line, count]) => (left.get(line) ?? 0) >= count);
}

function locateNew(state: EditorState, blocks: JournalBlock[]): EditorState {
  const { attempt, tried } = state;
  if (tried?.readBack === "landed") {
    return onLandedBlock(state, tried, blocks);
  }
  if (attempt == null) {
    return state;
  }
  const { time, lines, prior } = attempt;
  const copy = copies(blocks, time, lines)[prior];
  if (copy != null || tried == null || tried.readBack === "missing") {
    return onWrittenBlock(state, blocks, copy) ?? state;
  }
  const isHolder = (block: BlockKey) => block.time === time && holdsLines(block, lines);
  const holders = blocks.flatMap((block, ordinal) => (isHolder(block) ? [ordinal] : []));
  const before = tried.at.above.filter(isHolder).length;
  return onWrittenBlock(state, blocks, holders[before]) ?? state;
}

export function hasFailedTry({ attempt, tried, strayed }: EditorState): boolean {
  return attempt != null || tried != null || strayed === true;
}

export function lineToName({ text, base }: EditorState): string {
  const lines = bulletsOf(text.split("\n"));
  return lines.find((line) => !base.includes(line)) ?? lines[0] ?? "";
}

export function withLastTry(state: EditorState, last: EditorState): EditorState {
  const { target, base, baseLines, attempt, tried, strayed } = last;
  return { ...state, target, base, baseLines, attempt, tried, strayed };
}

export function mayHaveLanded(
  state: EditorState,
  placed: EditorState,
  blocks: JournalBlock[],
): boolean {
  const { target } = state;
  if (target.kind === "new") {
    return newLineMayHaveLanded(placed, blocks);
  }
  return (
    placed.tried != null &&
    placed.tried.readBack == null &&
    !lostBlock(placed, blocks) &&
    !holdsBlock(blocks, target.at)
  );
}

function newLineMayHaveLanded(state: EditorState, blocks: JournalBlock[]): boolean {
  const { attempt, tried } = state;
  if (attempt == null || tried == null || tried.readBack != null) {
    return false;
  }
  const { above } = tried.at;
  const atItsTime = (block: BlockKey) => block.time === attempt.time;
  return blocks.filter(atItsTime).length > above.filter(atItsTime).length;
}

export function afterReadingBack(state: EditorState, blocks: JournalBlock[]): EditorState {
  const { tried, target } = state;
  if (tried == null) {
    const isStillThere = target.kind === "block" && findUnchanged(blocks, target.at) != null;
    return isStillThere ? knownMissing(state) : state;
  }
  if (tried.readBack != null) {
    return state;
  }
  const placed = locate(state, blocks);
  if (placed.tried == null && placed.target.kind === "block") {
    return { ...state, tried: { ...tried, at: placed.target.at, readBack: "landed" } };
  }
  const isUnsure =
    state.target.kind === "block"
      ? findUnchanged(blocks, state.target.at) == null
      : newLineMayHaveLanded(placed, blocks);
  return isUnsure ? state : knownMissing(state);
}

export function knownMissing(state: EditorState): EditorState {
  return state.tried == null
    ? { ...state, strayed: undefined }
    : { ...state, tried: { ...state.tried, readBack: "missing" } };
}

export function followingOwnSave(
  state: EditorState,
  before: JournalBlock[],
  after: JournalBlock[],
): EditorState {
  if (state.target.kind !== "block") {
    return state;
  }
  const found = findUnchanged(before, state.target.at);
  const now = found == null ? undefined : remap(before, after).get(found);
  const at = now == null ? null : addressOf(after, now);
  const isSameBlock = at != null && found != null && at.block.raw === before[found].raw;
  return isSameBlock && !sameAddress(at, state.target.at)
    ? { ...state, target: { kind: "block", at } }
    : state;
}

export function landedAfter(state: EditorState, page: JournalBlock[]): boolean {
  const { target, tried } = state;
  if (tried?.readBack !== "landed" || holdsBlock(page, tried.at)) {
    return false;
  }
  return lostBlock(locate(state, page), page) || (target.kind === "block" && holdsBlock(page, target.at));
}

export function locateOnPage(state: EditorState, blocks: JournalBlock[]): EditorState {
  return landedAfter(state, blocks) ? state : locate(state, blocks);
}

export function strayedFrom(state: EditorState, blocks: JournalBlock[]): EditorState {
  return lostBlock(locate(state, blocks), blocks) ? { ...state, strayed: true } : state;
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

export function asNewLines(state: EditorState, lines: string[]): EditorState {
  return { ...asNewBlock(state), text: lines.join("\n"), attempt: null, tried: undefined };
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
  return state.target.kind === "block"
    ? locateEdit(state, state.target.at, blocks)
    : locateNew(state, blocks);
}

/**
 * Where the page draws the open field: the block a session edits, or
 * null for the bottom line. A new line has no block to follow, and only
 * a save settles its failed attempt, so a note read never moves it.
 */
export function fieldPlace(
  state: EditorState | null,
  blocks: DrawnBlock[],
): number | null {
  if (state == null || state.target.kind !== "block") {
    return null;
  }
  const note = noteUnder(blocks);
  const at = blockAt(note, locateOnPage(state, note).target);
  return at == null || note === blocks ? at : drawnOrdinal(blocks.map(opensOf), at);
}

export type Opens = { line: number } | { note: JournalBlock[]; ordinal: number };
export type DrawnBlock = JournalBlock & { opens?: Opens };

function opensOf(block: DrawnBlock): Opens | undefined {
  return block.opens;
}

function noteUnder(blocks: DrawnBlock[]): JournalBlock[] {
  if (blocks.every((block) => block.opens == null)) {
    return blocks;
  }
  const kept = blocks.map(opensOf).find((opens) => opens != null && "note" in opens);
  return kept != null && "note" in kept ? kept.note : [];
}

function drawnOrdinal(opens: (Opens | undefined)[], ordinal: number): number | null {
  const at = opens.findIndex((one) => one != null && "note" in one && one.ordinal === ordinal);
  return at < 0 ? null : at;
}

export function drawWaiting(
  page: JournalPage,
  text: string,
  lines: EditorState[],
  isFood: FoodCheck = NEVER_FOOD,
): JournalPage {
  const note = page.blocks;
  const opens: Opens[] = note.map((_block, ordinal) => ({ note, ordinal }));
  let drawn = text;
  for (const line of lines.filter(({ day }) => day == null || day === page.day)) {
    const located = locateOnPage(line, note);
    const lost = lostBlock(located, note);
    const placed = lost ? asNewBlock(located) : located;
    const blocks = parseDailyNote(drawn);
    const at =
      placed.target.kind === "block"
        ? drawnOrdinal(opens, findBlock(note, placed.target.at) ?? -1)
        : null;
    const target = at == null ? placed.target : blockTarget(blocks, at);
    const isUnchanged = !hasFailedTry(line) && untouched(located, isFood);
    if (target == null || (target.kind === "block" && at == null) || (lost && isUnchanged)) {
      continue;
    }
    const edit = editOf({ ...placed, target }, "", blocks, isFood);
    const plan = edit == null ? null : planEdit(drawn, edit);
    if (plan?.outcome !== "written") {
      continue;
    }
    drawn = plan.text;
    if (at == null) {
      opens.push({ line: line.id });
    } else if (parseDailyNote(drawn).length < blocks.length) {
      opens.splice(at, 1);
    } else {
      opens[at] = { line: line.id };
    }
  }
  if (drawn === text) {
    return page;
  }
  const shown = journalPage(page.day, drawn);
  const blocks: DrawnBlock[] = shown.blocks.map((block, at) => ({ ...block, opens: opens[at] }));
  return { ...shown, blocks };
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
    return { ...state, target, attempt: null, tried: undefined, strayed: undefined };
  }
  return {
    ...state,
    target,
    base: savedBullets(edit),
    baseLines: bulletLines(edit.lines),
    attempt: null,
    tried: undefined,
    strayed: undefined,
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
  const tried =
    landed?.kind === "block"
      ? { at: landed.at, base: savedBullets(edit), baseLines: bulletLines(edit.lines) }
      : landed == null
        ? state.tried
        : undefined;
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
      tried,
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
    tried,
    strayed: landed?.kind === "new" ? true : state.strayed,
  };
}
