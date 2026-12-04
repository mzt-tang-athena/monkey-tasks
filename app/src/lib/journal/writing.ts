import {
  bulletsOf,
  parseDailyNote,
  sameLines,
  type EditTarget,
  type JournalBlock,
  type JournalEdit,
} from "./format";

/**
 * One writing session on the page (ADR 20261127-journal-tap-to-write).
 * A session holds where its text goes and the text so far. The page
 * opens one, saves on Return and on the keyboard going down, and
 * closes. Nothing here touches the vault.
 */
export type EditorState = {
  /** Names one session. A save updates only the session it started in. */
  id: number;
  target: EditTarget;
  /** The field's text: one bullet per line, no `- `. */
  text: string;
  /**
   * The block's bullets as the last save left them. A save merges the
   * session's changes from here, so a line another app wrote in the
   * same block survives a retry.
   */
  base: string[];
  /** Set after a failed save, so a retry can find that it landed. */
  retry: boolean;
};

/** The bottom line of a fresh session, its clock still live. */
export function openNew(time: string | null = null, id = 0): EditorState {
  return { id, target: { kind: "new", time }, text: "", base: [], retry: false };
}

/** A block's bullets as the field shows them. */
export function blockText(block: JournalBlock): string {
  return block.entries.map((entry) => entry.text).join("\n");
}

/** A session that edits a block already on the page. */
export function openBlock(
  block: JournalBlock,
  ordinal: number,
  id = 0,
): EditorState {
  const bullets = block.entries.map((entry) => entry.text);
  return {
    id,
    target: { kind: "block", ordinal, time: block.time },
    text: bullets.join("\n"),
    base: bullets,
    retry: false,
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

/** The line a caret sits on, counted from 0. */
export function lineAt(text: string, caret: number): number {
  return text.slice(0, Math.max(0, caret)).split("\n").length - 1;
}

/** The first keystroke fixes a new block's time. */
export function typed(
  state: EditorState,
  text: string,
  clock: string,
): EditorState {
  if (
    state.target.kind === "new" &&
    state.target.time == null &&
    text.trim() !== ""
  ) {
    return { ...state, text, target: { kind: "new", time: clock } };
  }
  return { ...state, text };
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
): JournalEdit | null {
  const lines = state.text.split("\n");
  const bullets = bulletsOf(lines);
  if (state.target.kind === "new") {
    if (bullets.length === 0) {
      return null;
    }
    return {
      kind: "append",
      time: state.target.time ?? clock,
      lines,
      retry: state.retry,
    };
  }
  const block = blocks[state.target.ordinal];
  if (bullets.length === 0 && (block == null || block.entries.length === 0)) {
    return null;
  }
  return {
    kind: "block",
    ordinal: state.target.ordinal,
    time: state.target.time,
    lines,
    from: state.base,
  };
}

/**
 * Where the session's text lands once the note holds it. A new block
 * is the last one with its time. A block that lost its last bullet is
 * gone, so the text waits on a new line with the same time.
 */
export function nextTarget(
  blocks: JournalBlock[],
  state: EditorState,
): EditTarget {
  const time = state.target.time;
  if (time == null) {
    return state.target;
  }
  if (state.target.kind === "block") {
    const here = blocks[state.target.ordinal];
    if (here != null && here.time === time) {
      return state.target;
    }
  }
  const found =
    state.target.kind === "new"
      ? blocks.map((block) => block.time).lastIndexOf(time)
      : blocks.findIndex((block) => block.time === time);
  return found < 0
    ? { kind: "new", time }
    : { kind: "block", ordinal: found, time };
}

/** The block a session edits, when the page still holds it. */
export function blockAt(
  blocks: JournalBlock[],
  target: EditTarget,
): number | null {
  if (target.kind !== "block") {
    return null;
  }
  return blocks[target.ordinal]?.time === target.time ? target.ordinal : null;
}

/**
 * The session once the note holds its save: the text lands on the block
 * it went to, and the block's bullets become the base for the next
 * save. Only a save that landed moves the base, because a failed one
 * leaves the note as the session found it.
 *
 * A merge can bring in a line another app wrote, and the field takes
 * those bullets too, so the operator sees the line and the next save
 * cannot read it as deleted. Text typed after the save stays as it is:
 * the base is then the session's own bullets, and the next save still
 * merges the note's lines back in.
 */
export function settled(
  state: EditorState,
  text: string,
  saved: string[] = bulletsOf(state.text.split("\n")),
): EditorState {
  const blocks = parseDailyNote(text);
  const target = nextTarget(blocks, state);
  const block = target.kind === "block" ? blocks[target.ordinal] : undefined;
  if (block == null) {
    return { ...state, target, retry: false };
  }
  const bullets = block.entries.map((entry) => entry.text);
  if (sameLines(bullets, saved)) {
    // The note says what the field says. Leave the text as typed, so a
    // blank line Return made in the middle of the block stays put.
    return { ...state, target, base: bullets, retry: false };
  }
  const typedOn = !sameLines(bulletsOf(state.text.split("\n")), saved);
  return {
    ...state,
    target,
    text: typedOn ? state.text : joinBullets(bullets, state.text),
    base: typedOn ? saved : bullets,
    retry: false,
  };
}

/**
 * Where the caret goes when a save replaces the field's text. The
 * operator's own line keeps the caret: a blank last line moves below
 * the merged lines, so the caret goes to the end with it; any other
 * place stays where it was.
 */
export function caretAfter(
  before: string,
  after: string,
  at: number,
): number {
  if (before.endsWith("\n")) {
    return after.length;
  }
  return Math.min(Math.max(at, 0), after.length);
}

/** The field's text for a block's bullets, keeping a blank last line. */
function joinBullets(bullets: string[], text: string): string {
  const joined = bullets.join("\n");
  return text.endsWith("\n") ? `${joined}\n` : joined;
}

/**
 * The session after a save failed: its text, and the base a retry plans
 * from. That base is the block as the failed plan read it, so a merge
 * that already showed in the field is not merged a second time.
 */
export function reverted(state: EditorState, note: string): EditorState {
  const blocks = parseDailyNote(note);
  const target = nextTarget(blocks, state);
  const block = target.kind === "block" ? blocks[target.ordinal] : undefined;
  return {
    ...state,
    base: block == null ? state.base : block.entries.map((entry) => entry.text),
    retry: true,
  };
}
