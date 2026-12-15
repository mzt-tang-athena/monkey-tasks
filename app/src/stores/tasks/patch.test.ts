import { describe, expect, it } from "vitest";
import {
  taskFrontmatter,
  validateNote,
  workFrontmatter,
} from "@monkey-tasks/schemas";
import { applyPatch, applyPatchText } from "./patch";
import type { TaskItem } from "@/types/task";

function task(text: string): TaskItem {
  return {
    id: "content://vault/Tasks/Call.md",
    rev: text.length.toString(),
    name: "Call",
    body: "",
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "harsh",
    },
  };
}

const note = `---
kind: "[[tasks]]"
created: 2026-10-20
---

Body stays.
`;

describe("applyPatch", () => {
  it("changes the data and gives the row a new revision", () => {
    const before = task(note);
    const after = applyPatch(before, { completed: "2026-10-22" });
    expect(after.data?.completed).toBe("2026-10-22");
    expect(after.rev).not.toBe(before.rev);
    expect(before.data?.completed).toBeUndefined();
  });

  it("removes a key on null and returns the same row when nothing changes", () => {
    const done = applyPatch(task(note), { completed: "2026-10-22" });
    const undone = applyPatch(done, { completed: null });
    expect(undone.data?.completed).toBeUndefined();
    expect(applyPatch(done, { completed: "2026-10-22" })).toBe(done);
  });

  it("chains: the second patch builds on the first", () => {
    const once = applyPatch(task(note), { due: "2026-10-23" });
    const twice = applyPatch(once, { due: "2026-10-24" });
    expect(twice.data?.due).toBe("2026-10-24");
    expect(once.data?.due).toBe("2026-10-23");
  });

  it("leaves an unreadable note alone", () => {
    const broken: TaskItem = { ...task(note), data: null };
    expect(applyPatch(broken, { due: "2026-10-24" })).toBe(broken);
  });
});

describe("applyPatchText for the vault", () => {
  it("keeps a note valid when a tick drops reminders and a drag adds one", () => {
    const recurring = `---
kind: "[[tasks]]"
created: 2026-10-23
due: 2026-10-23T07:00
recurrence: FREQ=WEEKLY
list: "[[Main]]"
reminders:
  - 2026-10-23T07:00
---
`;
    const ticked = applyPatchText(recurring, {
      due: "2026-10-30",
      reminders: null,
    });
    const dragged = applyPatchText(ticked, {
      due: "2026-11-01T07:00",
      reminders: ["2026-11-01T07:00"],
    });

    expect(dragged).toContain("reminders:\n  - 2026-11-01T07:00");
    expect(dragged).not.toContain("reminders:   -");
    const note = validateNote("Call.md", dragged, taskFrontmatter);
    expect(note.data).not.toBeNull();
    expect(note.data?.reminders).toEqual(["2026-11-01T07:00"]);
  });

  it("keeps the deed kind and every other property", () => {
    const deed = `---
kind: "[[deeds]]"
status: "[[active]]"
created: 2026-09-12
parent deed: "[[Garden]]"
categories:
  - "[[digital]]"
after: "[[Order things]]"
---

Water the beds.
`;
    const after = applyPatchText(deed, { due: "2026-10-29" });
    expect(after).toContain('kind: "[[deeds]]"');
    expect(after).toContain('status: "[[active]]"');
    expect(after).toContain('parent deed: "[[Garden]]"');
    expect(after).toContain('categories:\n  - "[[digital]]"');
    expect(after).toContain('after: "[[Order things]]"');
    const checked = validateNote("Water the beds.md", after, workFrontmatter);
    expect(checked.data?.kind).toBe("[[deeds]]");
    expect(checked.data?.due).toBe("2026-10-29");
  });
});
