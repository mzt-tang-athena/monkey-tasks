import { serializeValue } from "@/utils/yaml";

type FrontmatterSpan = {
  body: string;
  start: number;
  end: number;
  /** Index right after the opening "---\n" line, where keys live. */
  insertAt: number;
};

/** The frontmatter block that opens a note, or null when it has none. */
export function frontmatterSpan(text: string): FrontmatterSpan | null {
  const match = /^(\uFEFF?)---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) {
    return null;
  }
  const insertAt = text.indexOf("\n") + 1;
  return {
    body: match[2],
    start: match[1].length,
    end: match[0].length,
    insertAt,
  };
}

/**
 * Surgically edit one frontmatter property, preserving everything else
 * in the file byte for byte. `null` removes the property. List values
 * are written in the vault's block style.
 */
export function updateProperty(
  text: string,
  key: string,
  value: string | string[] | number | null,
): string {
  const span = frontmatterSpan(text);
  if (!span) {
    throw new Error("note has no frontmatter block");
  }
  const lines = span.body.split(/\r?\n/);
  const keyIndex = lines.findIndex((line) =>
    new RegExp(`^${key}\\s*:`, "i").test(line),
  );
  if (keyIndex === -1) {
    if (value === null) {
      return text;
    }
    const serialized = serializeValue(value);
    // An array always goes on its own lines. A one-item array used to
    // land inline ("reminders:   - 09:00"), which YAML reads as a
    // string, so the note failed validation and its row vanished.
    const insert = Array.isArray(value)
      ? value.length === 0
        ? [`${key}:`]
        : [`${key}:`, serializeValue(value)]
      : serialized === ""
        ? [`${key}:`]
        : [`${key}: ${serialized}`];
    lines.push(...insert);
    return replaceSpan(text, span, lines.join("\n"));
  }
  // Find the extent of the property: its line plus any block list
  // items that follow it. Any indent counts, none included, because
  // Obsidian, other editors, and older versions of this app have
  // written no indent, two spaces, four spaces, and tabs. Missing an
  // item here would leave it behind under the next key.
  let endIndex = keyIndex + 1;
  while (endIndex < lines.length && /^[ \t]*- /.test(lines[endIndex])) {
    endIndex += 1;
  }
  if (value === null) {
    lines.splice(keyIndex, endIndex - keyIndex);
  } else {
    // Arrays always render in the vault's block style under the key.
    const replacement = Array.isArray(value)
      ? value.length === 0
        ? [`${key}:`]
        : [`${key}:`, serializeValue(value)]
      : value === ""
        ? [`${key}:`]
        : [`${key}: ${serializeValue(value)}`];
    lines.splice(keyIndex, endIndex - keyIndex, ...replacement);
  }
  return replaceSpan(text, span, lines.join("\n"));
}

function replaceSpan(
  text: string,
  span: FrontmatterSpan,
  newBody: string,
): string {
  // The span ends after the closing fence's own newline, so the text
  // after it is the body as it was, blank first line and all.
  const before = text.slice(0, span.start);
  const after = text.slice(span.end);
  const eol = text.slice(span.start, span.end).includes("\r\n") ? "\r\n" : "\n";
  const fence = `---\n${newBody}\n---\n`.replace(/\r?\n/g, eol);
  return `${before}${fence}${after}`;
}

/**
 * Write a list property in the vault's block style, or remove the
 * property when the list is empty, so a note never keeps an empty key.
 */
export function setBlockList(
  text: string,
  key: string,
  values: string[],
): string {
  return updateProperty(text, key, values.length === 0 ? null : values);
}

/**
 * Replace everything below the frontmatter block. The fence keeps the
 * newline that separates it from the body, so a body starting with a
 * newline keeps its blank line.
 */
export function replaceBody(text: string, body: string): string {
  const span = frontmatterSpan(text);
  if (!span) {
    throw new Error("note has no frontmatter block");
  }
  return joinBody(text.slice(0, span.end), body);
}

export function joinBody(head: string, body: string): string {
  if (head === "" || body === "" || head.endsWith("\n")) {
    return `${head}${body}`;
  }
  return `${head}${head.includes("\r\n") ? "\r\n" : "\n"}${body}`;
}
