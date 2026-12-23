import { parseFrontmatter } from "@mzt-tang-athena/schemas";
import { linkTarget, linkWords } from "@/lib/references/links";
import type { VaultReader } from "@/lib/vault/adapter";
import type { ReferenceNote } from "@/types/reference";

/** The folder under the granted root that holds the reference notes. */
export const REFERENCES_FOLDER = "References";

/** Frontmatter words, with a wikilink's alias in words. */
function words(value: string | string[] | null | undefined): string[] {
  if (value == null) {
    return [];
  }
  return (Array.isArray(value) ? value : [value])
    .map(linkWords)
    .filter((word) => word !== "");
}

/** One reference note, as the picker lists it and the preview shows it. */
export function referenceOf(
  fileName: string,
  uri: string,
  text: string,
): ReferenceNote {
  const note = parseFrontmatter(fileName, text);
  const types = words(note.values.types);
  // The parser keeps an empty property as null, so the key's presence is
  // what marks a `food types` field, not its value (ADR 20261127,
  // amended 2026-12-03).
  const foodTypes = Object.prototype.hasOwnProperty.call(
    note.values,
    "food types",
  );
  const typeValues = note.values.types == null
    ? []
    : Array.isArray(note.values.types)
      ? note.values.types
      : [note.values.types];
  // Obsidian matches a link's target without regard to case, so a note
  // that writes `[[Recipes]]` is the same recipe as `[[recipes]]`.
  const recipe = typeValues.some(
    (type) => linkTarget(type).toLowerCase() === "recipes",
  );
  return {
    name: note.title,
    uri,
    text,
    body: note.body,
    ingredients: words(note.values.ingredients),
    categories: words(note.values.categories),
    types,
    food: foodTypes || recipe,
  };
}

/**
 * Every note in the References folder, sorted by name. A vault with no
 * folder holds no references, and a note the adapter cannot read is
 * dropped rather than failing the whole read (ticket 0091): the picker
 * is a convenience, not a gate on the task.
 */
export async function loadReferences(
  adapter: VaultReader,
  root: string | null,
): Promise<ReferenceNote[]> {
  if (root == null) {
    return [];
  }
  const folder = await adapter.findFolder(root, REFERENCES_FOLDER);
  if (folder == null) {
    return [];
  }
  const entries = await adapter.list(folder);
  const files = entries.filter(
    (entry) => !entry.isFolder && entry.name.endsWith(".md"),
  );
  const read = await Promise.allSettled(
    files.map(async (file) =>
      referenceOf(file.name, file.uri, await adapter.read(file.uri)),
    ),
  );
  return read
    .flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
}
