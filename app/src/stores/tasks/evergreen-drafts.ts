import { parseFrontmatter } from "@monkey-tasks/schemas";
import { safeFileName } from "@/lib/vault/file-name";
import { updateProperty } from "@/lib/vault/frontmatter";
import { nowStamp } from "@/utils/dates";
import type { StoredTask, TaskFields, WorkData } from "@/types/task";
import type { NoteDraft } from "./capture-draft";
import { spawnFileName, type TakenNames } from "./spawn";

/** The note text for these properties, in this order, through the one serializer. */
function noteText(properties: [string, string][]): string {
  let text = "---\n\n---\n";
  for (const [key, value] of properties) {
    text = updateProperty(text, key, value);
  }
  return text;
}

/** An evergreen the strip's Add makes: a name, and `makes: "[[tasks]]"`. */
export function evergreenDraft(
  name: string,
  created: string = nowStamp(),
): NoteDraft {
  const fileName = `${safeFileName(name)}.md`;
  const content = noteText([
    ["kind", "[[series]]"],
    ["created", created],
    ["makes", "[[tasks]]"],
  ]);
  return {
    name,
    fileName,
    content,
    body: parseFrontmatter(fileName, content).body,
    data: {
      kind: "[[series]]",
      created,
      makes: "[[tasks]]",
    } as WorkData,
  };
}

/**
 * The owed task a drop of an evergreen writes. It is named
 * `<name> <date>.md` as ADR 0027 names an occurrence, carries the
 * evergreen's display name as its `title`, and links the evergreen with
 * `series`. The evergreen itself never changes.
 */
export function occurrenceDraft(
  evergreen: TaskFields & Pick<StoredTask, "fileName">,
  due: string,
  taken: TakenNames,
  created: string = nowStamp(),
): NoteDraft {
  const title = evergreen.data?.title ?? evergreen.name;
  const fileName = spawnFileName(title, due, taken);
  const series = `[[${evergreen.fileName.replace(/\.md$/, "")}]]`;
  const content = noteText([
    ["kind", "[[tasks]]"],
    ["created", created],
    ["title", title],
    ["due", due],
    ["series", series],
  ]);
  return {
    name: title,
    fileName,
    content,
    body: parseFrontmatter(fileName, content).body,
    data: {
      kind: "[[tasks]]",
      created,
      title,
      due,
      series,
      "alert weight": "quiet",
    } as WorkData,
  };
}
