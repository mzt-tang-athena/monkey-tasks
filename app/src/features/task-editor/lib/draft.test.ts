import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import {
  decode,
  findTask,
  frontmatterEntries,
  isWorkNote,
  taskAt,
} from "./draft";

function item(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: "content://vault/Tasks/Call.md",
    uri: "content://vault/Tasks/Call.md",
    fileName: "Call.md",
    name: "Call",
    text: "",
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "harsh",
    },
    body: "\nOld body.\n",
    ...overrides,
  };
}

describe("decode", () => {
  it("decodes a percent escape", () => {
    expect(decode("a%20b")).toBe("a b");
  });

  it("returns the value when it is not valid escape text", () => {
    expect(decode("100%")).toBe("100%");
  });
});

describe("findTask", () => {
  const stored = item({ id: "content://vault/Tasks/Call%20Mum.md" });
  const tasks = [item({ id: "other" }), stored];

  it("finds a task by its exact id", () => {
    expect(findTask(tasks, "other")?.id).toBe("other");
  });

  it("finds a task when the route decoded the id once", () => {
    expect(findTask(tasks, "content://vault/Tasks/Call Mum.md")).toBe(stored);
  });

  it("finds a task when the stored id is the decoded form", () => {
    const plain = item({ id: "content://vault/Tasks/Call Mum.md" });
    expect(findTask([plain], "content://vault/Tasks/Call%20Mum.md")).toBe(plain);
  });

  it("returns undefined for an unknown id", () => {
    expect(findTask(tasks, "missing")).toBeUndefined();
  });
});

describe("taskAt", () => {
  const uri = "content://vault/Tasks/Call%20Mum.md";
  const made = item({ id: "pending://1", uri });

  it("finds a task by its file, whatever its id", () => {
    expect(taskAt([item(), made], uri)).toBe(made);
  });

  it("finds a task when the route decoded the uri once", () => {
    expect(taskAt([item(), made], "content://vault/Tasks/Call Mum.md")).toBe(made);
  });

  it("prefers the note at the uri to a renamed task that began there", () => {
    const renamed = item({ id: uri, uri: "content://vault/Tasks/Call%20later.md" });
    const taker = item({ id: `${uri}#2`, uri });
    expect(taskAt([renamed, taker], uri)).toBe(taker);
  });

  it("follows a renamed task from its old uri while no note is there", () => {
    const renamed = item({ id: uri, uri: "content://vault/Tasks/Call%20later.md" });
    expect(taskAt([renamed], uri)).toBe(renamed);
  });
});

describe("isWorkNote", () => {
  it("accepts a task", () => {
    expect(isWorkNote(item())).toBe(true);
  });

  it("accepts a deed", () => {
    const deed = item({
      data: {
        kind: "[[deeds]]",
        status: "[[active]]",
        created: "2026-10-20",
        "alert weight": "harsh",
      },
    });
    expect(isWorkNote(deed)).toBe(true);
  });

  it("accepts a quest", () => {
    const quest = item({
      data: {
        kind: "[[quests]]",
        created: "2026-10-20",
        due: "2026-10-28",
        "alert weight": "harsh",
      },
    });
    expect(isWorkNote(quest)).toBe(true);
  });

  it("rejects a note with no parsed data", () => {
    expect(isWorkNote(item({ data: null }))).toBe(false);
  });
});

describe("frontmatterEntries", () => {
  it("lists the keys in file order, with lists joined", () => {
    const text =
      '---\nkind: "[[deeds]]"\nstatus: "[[active]]"\ncreated: 2026-10-20\n---\n\nBody\n';
    const entries = frontmatterEntries(text);

    expect(entries.map(([key]) => key)).toEqual(["kind", "status", "created"]);
    expect(entries[0]).toEqual(["kind", "[[deeds]]"]);
  });

  it("returns nothing for a note with no frontmatter", () => {
    expect(frontmatterEntries("Just text\n")).toEqual([]);
  });
});

describe("an evergreen in the editor", () => {
  const evergreen: TaskItem = {
    id: "vault:Read",
    uri: "vault:Read",
    fileName: "Read.md",
    name: "Read",
    text: "",
    data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    body: "",
  };

  it("opens in the editor", () => {
    expect(isWorkNote(evergreen)).toBe(true);
  });
});
