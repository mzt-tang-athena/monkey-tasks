import { parseFrontmatter, type AlertWeight } from "@mzt-tang-athena/schemas";
import { safeFileName } from "@/lib/vault/file-name";
import { updateProperty } from "@/lib/vault/frontmatter";
import type { WorkKindLink } from "@/types/task";
import { fingerprint } from "@/utils/fingerprint";

/** Everything the next occurrence of a recurring task keeps. */
export type SpawnInput = {
  title: string;
  /** The completed note's file name without ".md". */
  previous: string;
  /** The kind the next note carries. A quest keeps its kind. */
  kind: WorkKindLink;
  /** The series link the next note carries, when the note has one. */
  series: string | null;
  /** Stored date or datetime of the next occurrence. */
  due: string;
  recurrence: string;
  /** Storage link, for example "[[Focus]]"; null means Main. */
  list: string | null;
  /** Absolute datetimes for the next occurrence. */
  reminders: string[];
  /** How hard every alert of the next occurrence rings. */
  alertWeight: AlertWeight;
  body: string;
};

function link(name: string): string {
  return `[[${name}]]`;
}

/**
 * The new occurrence's file name: title and the due day, because a
 * series has no id and Obsidian resolves links by name. A name already
 * in the folder gets a counter, so two occurrences never collide.
 */
export function spawnFileName(
  title: string,
  due: string,
  taken: ReadonlySet<string>,
): string {
  const base = `${safeFileName(title)} ${due.slice(0, 10)}`;
  let candidate = `${base}.md`;
  for (let count = 2; taken.has(candidate); count += 1) {
    candidate = `${base} ${count}.md`;
  }
  return candidate;
}

/**
 * The next occurrence's note text: frontmatter through the one
 * serializer that quotes wikilinks, then the copied body.
 */
export function spawnContent(input: SpawnInput, created: string): string {
  const properties: [string, string | string[] | null][] = [
    ["kind", input.kind],
    ["created", created],
    ["title", input.title],
    ["due", input.due],
    ["recurrence", input.recurrence],
    ["list", input.list],
    ["reminders", input.reminders],
    // Only an alarm carries the key, so a normal reminder's note stays clean.
    ["alert weight", input.alertWeight === "harsh" ? "harsh" : null],
    ["series", input.series],
    ["recurrence previous", link(input.previous)],
  ];
  let text = "---\n\n---\n";
  for (const [key, value] of properties) {
    text = updateProperty(text, key, value);
  }
  return `${text}${input.body}`;
}

const KEYS_THE_TICK_WRITES = new Set([
  "kind",
  "title",
  "due",
  "recurrence",
  "list",
  "reminders",
  "alert weight",
  "series",
]);

const KEYS_NO_EDIT_CHANGES = new Set(["created", "recurrence previous", "order"]);

function contentOf(text: string): string {
  const { values, body } = parseFrontmatter("", text);
  const fields = Object.entries(values)
    .filter(([key, value]) => {
      const isEmpty = value == null || value.length === 0;
      return !KEYS_NO_EDIT_CHANGES.has(key) && !(isEmpty && KEYS_THE_TICK_WRITES.has(key));
    })
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const linesTheParserSkips = text
    .slice(0, text.length - body.length)
    .split(/\r?\n/)
    .filter((line) => !/^(---|\s*|[^:\s][^:]*:.*|[ \t]*- .*)$/.test(line));
  return JSON.stringify([fields, linesTheParserSkips, body]);
}

export function sameNote(a: string, b: string): boolean {
  return contentOf(a) === contentOf(b);
}

export function contentHash(text: string): string {
  const content = contentOf(text);
  return `${content.length}-${fingerprint(content)}`;
}
