import { safeFileName } from "@/lib/vault/file-name";
import { updateProperty } from "@/lib/vault/frontmatter";
import type { TaskFields } from "@/types/task";
import type { SpawnFields, SpawnInput } from "./task-domain";

export type { SpawnInput };

function link(name: string): string {
  return `[[${name}]]`;
}

export type TakenNames = { has(fileName: string): boolean };

export function spawnFileName(
  title: string,
  due: string,
  taken: TakenNames,
): string {
  const base = `${safeFileName(title)} ${due.slice(0, 10)}`;
  let candidate = `${base}.md`;
  for (let count = 2; taken.has(candidate); count += 1) {
    candidate = `${base} ${count}.md`;
  }
  return candidate;
}

export function spawnContent(input: SpawnInput, created: string): string {
  const properties: [string, string | string[] | null][] = [
    ["kind", input.kind],
    ["created", created],
    ["title", input.title],
    ["due", input.due],
    ["recurrence", input.recurrence],
    ["list", input.list],
    ["reminders", input.reminders],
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

function sameOrder(
  actual: readonly string[] | null | undefined,
  expected: readonly string[],
): boolean {
  const values = actual ?? [];
  return (
    values.length === expected.length &&
    values.every((value, index) => value === expected[index])
  );
}

export function isUntouchedSpawn(
  spawn: TaskFields,
  expected: SpawnInput,
): boolean {
  const data = spawn.data;
  if (data == null || data.completed != null) {
    return false;
  }
  return (
    data.title === expected.title &&
    data.kind === expected.kind &&
    (data.series ?? null) === (expected.series ?? null) &&
    data.due === expected.due &&
    data.recurrence === expected.recurrence &&
    (data.list ?? null) === (expected.list ?? null) &&
    sameOrder(data.reminders, expected.reminders) &&
    data["alert weight"] === expected.alertWeight &&
    data["recurrence previous"] === link(expected.previous) &&
    spawn.body === expected.body
  );
}

export type { SpawnFields };
