import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import {
  decode,
  draftOf,
  findTask,
  frontmatterEntries,
  isWorkNote,
} from "./draft";

function item(overrides: Partial<TaskItem> = {}): TaskItem {
  return {
    id: "content://vault/Tasks/Call.md",
    rev: "r1",
    name: "Call",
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

describe("draftOf", () => {
  it("seeds the draft from the note", () => {
    const task = item({
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "harsh",
        title: "Call Mum: Sunday",
        due: "2026-10-26",
        recurrence: "FREQ=WEEKLY",
        list: "[[Focus]]",
        reminders: ["2026-10-26T09:00"],
      },
    });

    expect(draftOf(task)).toEqual({
      name: "Call Mum: Sunday",
      kind: "[[tasks]]",
      status: null,
      due: "2026-10-26",
      recurrence: "FREQ=WEEKLY",
      list: "Focus",
      reminders: ["2026-10-26T09:00"],
      alertWeight: "harsh",
      body: "\nOld body.\n",
    });
  });

  it("seeds a deed's status", () => {
    const task = item({
      data: {
        kind: "[[deeds]]",
        status: "[[backlog]]",
        created: "2026-10-20",
        "alert weight": "harsh",
      },
    });

    expect(draftOf(task).status).toBe("[[backlog]]");
  });

  it("falls back to the file name and empty fields", () => {
    expect(draftOf(item())).toEqual({
      name: "Call",
      kind: "[[tasks]]",
      status: null,
      due: null,
      recurrence: null,
      list: null,
      reminders: [],
      alertWeight: "harsh",
      body: "\nOld body.\n",
    });
  });

  it("reads a note with no weight as a normal reminder", () => {
    const task = item({
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
      } as unknown as TaskItem["data"],
    });
    expect(draftOf(task).alertWeight).toBe("quiet");
  });

  it("reads a quiet note as Quiet", () => {
    const task = item({
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
      },
    });
    expect(draftOf(task).alertWeight).toBe("quiet");
  });
});

describe("frontmatterEntries", () => {
  it("lists the keys in order, with lists joined", () => {
    const entries = frontmatterEntries({
      kind: "[[tasks]]",
      created: "2026-10-20",
      reminders: ["2026-10-28T09:00", "2026-10-29T09:00"],
      "alert weight": "quiet",
    });

    expect(entries.map(([key]) => key)).toEqual([
      "kind",
      "created",
      "reminders",
      "alert weight",
    ]);
    expect(entries[0]).toEqual(["kind", "[[tasks]]"]);
    expect(entries[2]).toEqual([
      "reminders",
      "2026-10-28T09:00, 2026-10-29T09:00",
    ]);
  });

  it("returns nothing for a note with no frontmatter", () => {
    expect(frontmatterEntries(null)).toEqual([]);
  });
});

describe("an evergreen in the editor", () => {
  const evergreen: TaskItem = {
    id: "vault:Read",
    rev: "r1",
    name: "Read",
    data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    body: "",
  };

  it("opens in the editor and drafts as an evergreen", () => {
    expect(isWorkNote(evergreen)).toBe(true);
    expect(draftOf(evergreen).kind).toBe("[[series]]");
    expect(draftOf(evergreen).due).toBeNull();
  });
});
