import { afterEach, describe, expect, it, vi } from "vitest";
import type { TaskItem } from "@/types/task";
import { carryIds, pendingId } from "./rows";

function row(uri: string, id = uri): TaskItem {
  return {
    id,
    uri,
    fileName: uri.split("/").at(-1) ?? uri,
    name: uri,
    text: "",
    data: null,
    body: "",
  };
}

describe("pendingId", () => {
  afterEach(() => void vi.useRealTimers());

  it("gives two tasks made at one instant, or after the clock went back, ids of their own", () => {
    vi.useFakeTimers({ now: new Date("2099-01-02T09:00") });
    const ids = [pendingId(), pendingId()];
    vi.setSystemTime(new Date("2099-01-02T08:00"));
    ids.push(pendingId());

    expect(new Set(ids).size).toBe(3);
  });
});

describe("carryIds", () => {
  it("keeps a captured row's provisional id when the read names it by uri", () => {
    const old = [row("Tasks/Milk.md", "pending://1")];
    const next = [row("Tasks/Milk.md")];
    expect(carryIds(old, next).map((item) => item.id)).toEqual(["pending://1"]);
  });

  it("keeps a renamed row's first id", () => {
    const old = [row("Tasks/New.md", "Tasks/Old.md")];
    const next = [row("Tasks/New.md")];
    expect(carryIds(old, next)[0].id).toBe("Tasks/Old.md");
  });

  it("keeps a renamed row's first id when the file gets its first name back", () => {
    const old = [row("Tasks/New.md", "Tasks/Old.md")];

    expect(carryIds(old, [row("Tasks/Old.md")])[0].id).toBe("Tasks/Old.md");
  });

  it("gives a new note at a renamed row's old uri an id of its own", () => {
    const old = [row("Tasks/New.md", "Tasks/Old.md")];
    const next = [row("Tasks/Old.md"), row("Tasks/New.md")];
    const ids = carryIds(old, next).map((item) => item.id);
    expect(ids[1]).toBe("Tasks/Old.md");
    expect(ids[0]).not.toBe("Tasks/Old.md");
    expect(new Set(ids).size).toBe(2);
  });

  it("does not give a gone note's id away while a renamed row holds it", () => {
    const milk = row("Tasks/Milk.md");
    const back = carryIds([], carryIds([milk], []).concat(milk));
    const renamed = back.map((item) => ({ ...item, uri: "Tasks/Oat.md" }));
    const ids = carryIds(renamed, [row("Tasks/Oat.md"), milk]).map((item) => item.id);

    expect(new Set(ids).size).toBe(2);
  });

  it("keeps the id of the last task from a note that takes its name after an empty read", () => {
    const noteOn = (day: string) => ({ ...row("Tasks/Rent.md"), text: `---\ncreated: ${day}\n---\n` });
    const rent = noteOn("2026-10-20");
    expect(carryIds([rent], [])).toEqual([]);

    expect(carryIds([], [noteOn("2026-10-21")])[0].id).not.toBe(rent.id);
    expect(carryIds([], [rent])[0].id).toBe(rent.id);
  });

  it("keeps the id of a task that left from an old task that takes its name one read later", () => {
    const madeFrom = (name: string, ...own: string[]) => ({
      ...row(`Tasks/${name}.md`),
      text: ["---", "created: 2026-10-20", "---", "- [ ] gather", "- [ ] send", ...own].join("\n"),
    });
    const [tea, oats] = [madeFrom("Tea", "Green."), madeFrom("Oats", "Rolled.")];
    carryIds([tea, oats], [oats]);

    expect(carryIds([oats], [madeFrom("Tea", "Rolled.")])[0].id).not.toBe(tea.id);
    expect(carryIds([oats], [madeFrom("Tea", "Green.", "Loose."), oats])[0].id).toBe(tea.id);
  });

  it("returns the read's own list when no id changes", () => {
    const next = [row("Tasks/A.md"), row("Tasks/B.md")];
    expect(carryIds([row("Tasks/A.md")], next)).toBe(next);
    expect(carryIds(undefined, next)).toBe(next);
  });
});
