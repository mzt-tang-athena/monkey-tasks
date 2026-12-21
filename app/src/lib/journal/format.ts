import { frontmatterSpan } from "@/lib/vault/frontmatter";

/**
 * The daily note's grammar (ADR 20261112-journal-format) and its line
 * edit plan (ADR 20261127-journal-tap-to-write). Text in, journal out.
 * Nothing here touches the vault: `daily-note.ts` reads and writes the
 * file.
 *
 * The grammar is tolerant. A block the app did not write still parses,
 * an unknown line ends a block instead of failing the note, and every
 * byte outside the edited lines is preserved.
 */

/** A piece of one line of text, as the page draws it. */
export type TextSegment =
  | { kind: "text"; text: string }
  /** A `[[name]]` link. `text` is what shows: the alias or the name. */
  | { kind: "link"; text: string; name: string }
  /** An inline `#tag` the operator wrote, such as `#protein`. */
  | { kind: "tag"; text: string }
  /** The `Ate:` prefix of a food bullet, shown as a label. */
  | { kind: "ate"; text: string };

/** A food bullet, as the Food strip shows it. */
export type FoodLine = {
  /** The owning entry's id, so the strip and the page name one bullet. */
  id: string;
  /** The block's time as written, such as "12:40". */
  time: string;
  /** Plain text: no `Ate:`, no `#food`, links as their names. */
  label: string;
};

/** One `- ` bullet under a time line. */
export type JournalEntry = {
  /** The block's id and the bullet's index. */
  id: string;
  /** The bullet with `- ` removed. */
  text: string;
  /** Set when the bullet carries the `#food` tag. */
  food: FoodLine | null;
};

/** A time line and the bullets it owns. */
export type JournalBlock = {
  /** A hash of the block's lines and its ordinal (`blockId`). */
  id: string;
  /** The time line as written, such as "9:05". */
  time: string;
  /** The block's trimmed lines joined with "\n", whatever the file's EOL. */
  raw: string;
  entries: JournalEntry[];
};

/** One day, ready to render. Derived from the note text, never stored. */
export type JournalPage = {
  /** `YYYY-MM-DD`. */
  day: string;
  blocks: JournalBlock[];
  /** Every food entry in the note, in file order (newest last). */
  food: FoodLine[];
};

/** Where a writing session puts its text. */
export type EditTarget =
  /** A new block at the end of the note. `time` is null until the
      first keystroke fixes it, so the rail can tick. */
  | { kind: "new"; time: string | null }
  /** A block already on the page, named by its place and its time. */
  | { kind: "block"; ordinal: number; time: string };

/**
 * One save. `lines` are the field's lines as typed, one bullet each.
 * A new line's own `- ` drops, so no marker doubles. An empty line is
 * not a bullet: in a block it deletes the line it was, and at the end
 * it waits for text.
 */
export type JournalEdit =
  | {
      kind: "append";
      /** `HH:MM`, zero padded, local time. */
      time: string;
      lines: string[];
    }
  | {
      kind: "block";
      ordinal: number;
      time: string;
      lines: string[];
      /**
       * The bullets the session started from, when they differ from the
       * note now. The session's changes are merged into the note's
       * current bullets, so a line written in Obsidian survives a
       * retry.
       */
      from?: string[];
      /**
       * The field's line for each bullet in `from`, as it stood then.
       * The session's steps run from these lines, so a typed `- x` and
       * the note's `- - x`, which both show as `- x`, keep apart. With
       * none, the field showed each bullet as it is.
       */
      shown?: string[];
    };

/** What a save did, so the caller knows whether to write the file. */
export type EditOutcome =
  /** The text is new: write it. */
  | "written"
  /** The note already says this, as on a retry whose first try landed. */
  | "unchanged"
  /** The note no longer holds the block this edit names. */
  | "stale";

/** The embed Obsidian's daily template ends a note with. */
export const DAILY_EMBED = "![[daily.base]]";

const TIME_LINE = /^\d{1,2}:\d{2}$/;
const ATE_PREFIX = /^ate:\s*/i;
const LINK = /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^[\]]*))?\]\]/g;
const TAG = /(^|\s)(#[\p{L}\p{N}_][\p{L}\p{N}_/-]*)/gu;

/** A line that is only a clock time. The grammar's only block start. */
export function isTimeLine(line: string): boolean {
  return TIME_LINE.test(line.trim());
}

/** The local clock as the note writes it, `HH:MM`. */
export function timeLine(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

function isFoodToken(token: string): boolean {
  return (
    token.replace(/^[^#\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").toLowerCase() ===
    "#food"
  );
}

/**
 * Whether a bullet carries the machine marker. The tag is matched as a
 * whole token, so `#foodie` and `#food-based` are other tags.
 */
export function hasFoodTag(text: string): boolean {
  return text.split(/\s+/).some(isFoodToken);
}

function withoutFoodTag(text: string): string {
  return text
    .split(/\s+/)
    .filter((token) => token !== "" && !isFoodToken(token))
    .join(" ");
}

/** The `[[name]]` links in a line, in order. */
export function linksIn(
  text: string,
): { name: string; label: string; start: number; end: number }[] {
  return [...text.matchAll(LINK)].map((match) => {
    const name = match[1].trim();
    const alias = match[2]?.trim();
    return {
      name,
      label: alias == null || alias === "" ? name : alias,
      start: match.index,
      end: match.index + match[0].length,
    };
  });
}

function tagSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let at = 0;
  for (const match of text.matchAll(TAG)) {
    const start = match.index + match[1].length;
    if (start > at) {
      segments.push({ kind: "text", text: text.slice(at, start) });
    }
    segments.push({ kind: "tag", text: match[2] });
    at = start + match[2].length;
  }
  if (at < text.length) {
    segments.push({ kind: "text", text: text.slice(at) });
  }
  return segments;
}

/** A line cut into plain text, links and tags. */
export function segmentsOf(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let at = 0;
  for (const link of linksIn(text)) {
    segments.push(...tagSegments(text.slice(at, link.start)));
    segments.push({ kind: "link", text: link.label, name: link.name });
    at = link.end;
  }
  segments.push(...tagSegments(text.slice(at)));
  return segments;
}

/**
 * The segments the page draws for one bullet. A food bullet shows its
 * `Ate:` prefix as a label and hides the `#food` marker. Its other tags
 * stay, because they are the operator's own labels.
 */
export function entrySegments(entry: JournalEntry): TextSegment[] {
  if (entry.food == null) {
    return segmentsOf(entry.text);
  }
  const prefixed = ATE_PREFIX.test(entry.text);
  const rest = withoutFoodTag(entry.text.replace(ATE_PREFIX, ""));
  const body = segmentsOf(rest);
  if (!prefixed) {
    return body;
  }
  return [{ kind: "ate", text: "Ate" }, { kind: "text", text: " " }, ...body];
}

/** The plain words of a line: links as their names, tags kept. */
function plainOf(text: string): string {
  return segmentsOf(text)
    .map((segment) => segment.text)
    .join("");
}

/** The text the Food strip shows for one food bullet. */
export function foodLabel(text: string): string {
  return plainOf(withoutFoodTag(text.replace(ATE_PREFIX, "")));
}

/** FNV-1a, 32 bits. A render key only, never a security check. */
export function blockId(raw: string, ordinal: number): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < raw.length; index += 1) {
    hash ^= raw.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16).padStart(8, "0")}:${ordinal}`;
}

type Line = { start: number; end: number; next: number };

function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  const pattern = /[^\r\n]*(\r\n|\n|\r)?/g;
  for (const match of text.matchAll(pattern)) {
    if (match[0] === "") {
      break;
    }
    lines.push({
      start: match.index,
      end: match.index + match[0].length - (match[1]?.length ?? 0),
      next: match.index + match[0].length,
    });
  }
  return lines;
}

/** A block with the file lines it owns, for the edit plan. */
type BlockScan = {
  time: string;
  bullets: string[];
  /** The index of the time line in `linesOf`. */
  first: number;
  /** The index of the last bullet, or of the time line when it has none. */
  last: number;
};

type NoteScan = {
  lines: Line[];
  /** The trimmed text of each line, as the grammar reads it. */
  text: string[];
  blocks: BlockScan[];
  eol: string;
};

function scanNote(text: string): NoteScan {
  const lines = linesOf(text);
  const trimmed = lines.map((line) => text.slice(line.start, line.end).trim());
  const bodyStart = frontmatterSpan(text)?.end ?? 0;
  const blocks: BlockScan[] = [];
  let current: BlockScan | null = null;
  lines.forEach((line, index) => {
    if (line.start < bodyStart) {
      return;
    }
    const content = trimmed[index];
    if (isTimeLine(content)) {
      current = { time: content, bullets: [], first: index, last: index };
      blocks.push(current);
    } else if (current != null && content.startsWith("- ")) {
      current.bullets.push(content.slice(2).trim());
      current.last = index;
    } else {
      current = null;
    }
  });
  return {
    lines,
    text: trimmed,
    blocks,
    eol: text.includes("\r\n") ? "\r\n" : "\n",
  };
}

/**
 * The blocks in a note, in file order. The frontmatter is skipped, so a
 * time in a property never starts a block. A bullet outside any block,
 * such as a to-do list, is kept in the file and not shown.
 */
export function parseDailyNote(text: string): JournalBlock[] {
  return scanNote(text).blocks.map(({ time, bullets }, ordinal) => {
    const raw = [time, ...bullets.map((bullet) => `- ${bullet}`)].join("\n");
    const id = blockId(raw, ordinal);
    return {
      id,
      time,
      raw,
      entries: bullets.map((text, index) => {
        const entryId = `${id}:${index}`;
        const food = hasFoodTag(text)
          ? { id: entryId, time, label: foodLabel(text) }
          : null;
        return { id: entryId, text, food };
      }),
    };
  });
}

/** The page for one day: blocks in file order and the food lines. */
export function journalPage(day: string, text: string): JournalPage {
  const blocks = parseDailyNote(text);
  const food = blocks.flatMap((block) =>
    block.entries.flatMap((entry) => (entry.food == null ? [] : [entry.food])),
  );
  return { day, blocks, food };
}

/** Whether two bullet lists read the same, in the same order. */
export function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

/** One typed line as the note writes it: no `- `, no edge spaces. */
export function bulletText(line: string): string {
  return line.trim().replace(/^-\s+/, "").trim();
}

/** The bullets one session's text holds, empty lines dropped. */
export function bulletsOf(lines: string[]): string[] {
  return lines.map(bulletText).filter((line) => line !== "");
}

/** The field's lines that hold a bullet, as the field shows them. */
export function shownLines(lines: string[]): string[] {
  return lines
    .filter((line) => bulletText(line) !== "")
    .map((line) => line.trim());
}

/** One step from a list of lines to another. */
export type LineOp =
  { kind: "keep" | "delete"; at: number } | { kind: "insert"; line: string };

/** How much keeping one line as another is worth: 0 when it cannot. */
type Weigh = (before: string, after: string) => number;

const sameLine: Weigh = (before, after) => (before === after ? 1 : 0);

/** The steps from `before` to `after`, the heaviest common run kept. */
export function diffLines(
  before: string[],
  after: string[],
  weigh: Weigh = sameLine,
): LineOp[] {
  const width = after.length + 1;
  const common: number[][] = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(width).fill(0),
  );
  const kept = (row: number, column: number) => {
    const worth = weigh(before[row], after[column]);
    return worth > 0 ? common[row + 1][column + 1] + worth : 0;
  };
  for (let row = before.length - 1; row >= 0; row -= 1) {
    for (let column = after.length - 1; column >= 0; column -= 1) {
      common[row][column] = Math.max(
        kept(row, column),
        common[row + 1][column],
        common[row][column + 1],
      );
    }
  }
  const ops: LineOp[] = [];
  let row = 0;
  let column = 0;
  while (row < before.length && column < after.length) {
    if (kept(row, column) > 0 && kept(row, column) === common[row][column]) {
      ops.push({ kind: "keep", at: row });
      row += 1;
      column += 1;
    } else if (common[row + 1][column] >= common[row][column + 1]) {
      ops.push({ kind: "delete", at: row });
      row += 1;
    } else {
      ops.push({ kind: "insert", line: after[column] });
      column += 1;
    }
  }
  while (row < before.length) {
    ops.push({ kind: "delete", at: row });
    row += 1;
  }
  while (column < after.length) {
    ops.push({ kind: "insert", line: after[column] });
    column += 1;
  }
  return ops;
}
/**
 * The steps from one list of lines to another. A line keeps one that
 * reads the same once each drops its `- `, so a typed marker never
 * doubles a bullet. As many lines keep as can. Among those, a line
 * keeps the one with its own text first.
 */
function diffAlike(before: string[], after: string[]): LineOp[] {
  const alike = Math.min(before.length, after.length) + 1;
  return diffLines(before, after, (was, now) => {
    if (bulletText(was) !== bulletText(now)) {
      return 0;
    }
    return was === now ? alike + 1 : alike;
  });
}

/**
 * The session's own steps, from the field's lines at the last save to
 * its lines now. Both sides are the field's, so a typed `- x` never
 * takes the place of the note's `- - x`, which the field also shows as
 * `- x`. A keep or a delete names a bullet of `from` by its place.
 */
function sessionSteps(
  from: string[],
  shown: string[] | undefined,
  lines: string[],
): LineOp[] {
  const was = shown?.length === from.length ? shown : from;
  return diffAlike(was, shownLines(lines));
}

/**
 * The bullets the field's lines stand for, in the field's order: a line
 * kept since `from` stands for its bullet as the note read it, and a new
 * line for the bullet a save writes.
 */
export function lineBullets(
  from: string[],
  shown: string[] | undefined,
  lines: string[],
): string[] {
  return sessionSteps(from, shown, lines).flatMap((op) => {
    if (op.kind === "keep") {
      return [from[op.at]];
    }
    return op.kind === "insert" ? [bulletText(op.line)] : [];
  });
}

/** The bullets a save leaves the field's lines standing for. */
export function savedBullets(edit: JournalEdit): string[] {
  return edit.kind === "append" || edit.from == null
    ? bulletsOf(edit.lines)
    : lineBullets(edit.from, edit.shown, edit.lines);
}

type Planned = { kind: "keep"; at: number } | { kind: "insert"; line: string };

function planned(ops: LineOp[]): Planned[] {
  return ops.filter((op): op is Planned => op.kind !== "delete");
}

/**
 * The file lines a block writes, joined: a kept bullet keeps its bytes
 * and its own line ending, and a new one takes the note's.
 */
function mergeBullets(
  raw: string[],
  endings: string[],
  plan: Planned[],
  eol: string,
): string {
  const merged = plan.map((op) =>
    op.kind === "keep"
      ? { line: raw[op.at], ending: endings[op.at] }
      : { line: `- ${bulletText(op.line)}`, ending: eol },
  );
  return merged
    .map((entry, index) =>
      index < merged.length - 1 ? entry.line + entry.ending : entry.line,
    )
    .join("");
}

/**
 * A session's changes applied to the note as it is now. The steps run
 * from the bullets the session started from, so a line another app
 * wrote or deleted in the same block keeps its own fate, and the
 * session's own edit still lands. A base bullet finds the note's bullet
 * that reads as it does, the same text first.
 */
function mergeInto(
  current: string[],
  from: string[],
  steps: LineOp[],
): Planned[] {
  const merged: Planned[] = [];
  let at = 0;
  const find = (line: string) => {
    const same = current.indexOf(line, at);
    if (same >= 0) {
      return same;
    }
    return current.findIndex(
      (bullet, index) => index >= at && bulletText(bullet) === bulletText(line),
    );
  };
  for (const op of steps) {
    if (op.kind === "insert") {
      merged.push(op);
      continue;
    }
    const found = find(from[op.at]);
    if (found < 0) {
      continue;
    }
    for (; at < found; at += 1) {
      merged.push({ kind: "keep", at });
    }
    at = found + 1;
    if (op.kind === "keep") {
      merged.push({ kind: "keep", at: found });
    }
  }
  for (; at < current.length; at += 1) {
    merged.push({ kind: "keep", at });
  }
  return merged;
}

/** The bullets a block edit writes, each kept by its place or new. */
function planBlock(bullets: string[], edit: JournalEdit): Planned[] {
  if (edit.kind === "append" || edit.from == null) {
    return planned(diffAlike(bullets, shownLines(edit.lines)));
  }
  const steps = sessionSteps(edit.from, edit.shown, edit.lines);
  return sameLines(edit.from, bullets)
    ? planned(steps)
    : mergeInto(bullets, edit.from, steps);
}

/** The bytes of a block whose last bullet went: its lines and one gap. */
function removeBlock(text: string, scan: NoteScan, block: BlockScan): string {
  const lines = scan.lines;
  let from = lines[block.first].start;
  let to = lines[block.last].next;
  const after = lines[block.last + 1];
  const before = lines[block.first - 1];
  if (after != null && scan.text[block.last + 1] === "") {
    to = after.next;
  } else if (before != null && scan.text[block.first - 1] === "") {
    from = before.start;
  }
  // A block that ends the file keeps no line break it did not have.
  const last = lines[block.last];
  if (to === text.length && last.next === last.end && before != null) {
    from = Math.min(from, before.end);
  }
  return text.slice(0, from) + text.slice(to);
}

/**
 * The whole edit rule. An append goes at the end of the note, before
 * the embed, as `planAppend` does. A block edit finds its block by
 * place and time, then rewrites only the bullets that changed: every
 * other line keeps its bytes, and a block that loses its last bullet
 * loses its time line. `stale` means the note no longer holds that
 * block, so nothing is written.
 */
export function planEdit(
  text: string,
  edit: JournalEdit,
): { text: string; outcome: EditOutcome } {
  const lines = bulletsOf(edit.lines);
  if (edit.kind === "append") {
    if (lines.length === 0) {
      return { text, outcome: "unchanged" };
    }
    const block = [edit.time, ...lines.map((line) => `- ${line}`)].join("\n");
    const plan = planAppend(text, block);
    return {
      text: plan.text,
      outcome: plan.appended ? "written" : "unchanged",
    };
  }

  const scan = scanNote(text);
  const block = scan.blocks[edit.ordinal];
  if (block == null || block.time !== edit.time) {
    return { text, outcome: "stale" };
  }
  // The note already holds what this session would write: a retry whose
  // first try landed, or a save of text the note gained meanwhile.
  if (sameLines(block.bullets, lines)) {
    return { text, outcome: "unchanged" };
  }
  const next = planBlock(block.bullets, edit);
  if (next.length === 0) {
    return { text: removeBlock(text, scan, block), outcome: "written" };
  }

  const raw = block.bullets.map((_line, index) => {
    const line = scan.lines[block.first + 1 + index];
    return text.slice(line.start, line.end);
  });
  const endings = block.bullets.map((_line, index) => {
    const line = scan.lines[block.first + 1 + index];
    return text.slice(line.end, line.next);
  });
  const merged = mergeBullets(raw, endings, next, scan.eol);
  const timeLine = scan.lines[block.first];
  const startsEmpty = block.bullets.length === 0;
  const from = startsEmpty ? timeLine.next : scan.lines[block.first + 1].start;
  const to = startsEmpty ? timeLine.next : scan.lines[block.last].end;
  // A time line with no break after it needs one in front of the first
  // bullet. One with a line after it keeps that line's break.
  const atEnd = timeLine.next === timeLine.end;
  const lead = startsEmpty && atEnd ? scan.eol : "";
  const tail = startsEmpty && !atEnd ? scan.eol : "";
  const written = text.slice(0, from) + lead + merged + tail + text.slice(to);
  return { text: written, outcome: written === text ? "unchanged" : "written" };
}

/**
 * The whole append rule. The new block goes after the last line with
 * content, or before a trailing `![[daily.base]]` and the blank lines
 * in front of it. Every byte before and after the insert is kept, the
 * note keeps its own line ending, and the block sits one blank line
 * below the text above it and at least one above the embed. Two equal
 * entries in one minute both land.
 */
export function planAppend(
  text: string,
  block: string,
): { text: string; appended: boolean } {
  if (block.trim() === "") {
    return { text, appended: false };
  }

  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = linesOf(text);
  const content = (index: number) =>
    text.slice(lines[index].start, lines[index].end).trim();
  const lastContent = (before: number) => {
    let index = before - 1;
    while (index >= 0 && content(index) === "") {
      index -= 1;
    }
    return index;
  };

  let last = lastContent(lines.length);
  const embed = last >= 0 && content(last) === DAILY_EMBED;
  if (embed) {
    last = lastContent(last);
  }

  let cut = 0;
  let head = "";
  if (last >= 0) {
    const line = lines[last];
    cut = line.next;
    head = text.slice(0, cut) + (line.next === line.end ? eol : "") + eol;
  }
  const tail = text.slice(cut);
  const gap = embed && !/^[ \t]*(\r\n|\n|\r)/.test(tail) ? eol : "";
  const inserted = block.split("\n").join(eol) + eol + gap;
  return { text: head + inserted + tail, appended: true };
}
