import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import { changedFields, draftOf } from "./task-edit";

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

  it("drafts an evergreen with no date", () => {
    const evergreen = item({
      data: { kind: "[[series]]", created: "2026-10-01", makes: "[[tasks]]" },
    });

    expect(draftOf(evergreen).kind).toBe("[[series]]");
    expect(draftOf(evergreen).due).toBeNull();
  });
});

describe("changedFields", () => {
  it("names only the fields that differ, and compares reminders by value", () => {
    const from = draftOf(item());
    const edit = { ...from, due: "2026-10-26", reminders: [], kind: undefined };

    expect(changedFields(edit, from)).toEqual({ due: "2026-10-26" });
    expect(
      changedFields({ ...from, reminders: ["2026-10-26T09:00"] }, from),
    ).toEqual({ reminders: ["2026-10-26T09:00"] });
  });
});
