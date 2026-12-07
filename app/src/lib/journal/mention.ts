/**
 * The `@` mention on the journal page (ADR 20261127-journal-tap-to-write).
 * Text in, the token being typed and the text a pick writes out. Nothing
 * here touches the vault or the field: the page owns the caret, and a
 * pick is one more caret move.
 */

/** The `@` token the caret sits in: where it starts, where it ends, and
    the letters typed after the `@`. */
export type Mention = {
  /** The `@`'s index in the field's text. */
  start: number;
  /** The caret, where the typed letters stop. */
  end: number;
  /** The letters after the `@`, with no `@`. */
  query: string;
};

// A mention starts a word and holds letters, digits and the punctuation
// a reference file name can carry. A space ends it, so the list closes
// once the operator types past the name.
const MENTION = /(^|[\s([{])@([\p{L}\p{N}_'.-]*)$/u;

/**
 * The mention the caret sits in, or null. The `@` must start a word, so
 * an address such as `me@example` never opens the list, and a caret
 * inside an unfinished `[[link]]` opens nothing.
 */
export function mentionAt(text: string, caret: number): Mention | null {
  const at = Math.min(Math.max(caret, 0), text.length);
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  const line = text.slice(lineStart, at);
  const open = line.lastIndexOf("[[");
  if (open >= 0 && !line.slice(open).includes("]]")) {
    return null;
  }
  const match = MENTION.exec(line);
  if (match == null) {
    return null;
  }
  const start = lineStart + match.index + match[1].length;
  return { start, end: start + 1 + match[2].length, query: match[2] };
}

/**
 * The field's text once a pick replaces the mention with a wikilink,
 * and where the caret lands after it. An empty name changes nothing.
 */
export function insertMention(
  text: string,
  mention: Mention,
  name: string,
): { text: string; caret: number } {
  const link = name.trim() === "" ? "" : `[[${name.trim()}]]`;
  if (link === "") {
    return { text, caret: mention.end };
  }
  return {
    text: text.slice(0, mention.start) + link + text.slice(mention.end),
    caret: mention.start + link.length,
  };
}
