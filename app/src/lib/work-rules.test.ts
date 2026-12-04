import { describe, expect, it } from "vitest";
import type { DeedFrontmatter, TaskFrontmatter, WorkKind } from "@monkey-tasks/schemas";
import type { TaskItem, WorkData } from "@/types/task";
import { WORK_RULES, kindOf, showsOn } from "./work-rules";

function row(name: string, data: WorkData | null): TaskItem {
  return {
    id: name,
    uri: `vault:${name}`,
    fileName: `${name}.md`,
    name,
    text: "",
    data,
    body: "",
  };
}

const task: TaskFrontmatter = {
  kind: "[[tasks]]",
  created: "2026-10-20",
  "alert weight": "quiet",
};

const deed: DeedFrontmatter = {
  kind: "[[deeds]]",
  created: "2026-10-20",
  status: "[[active]]",
  "alert weight": "quiet",
};

describe("the work rules table", () => {
  it("has a row for every kind with all three rules", () => {
    const kinds: WorkKind[] = ["tasks", "deeds", "quests", "series"];
    for (const kind of kinds) {
      expect(WORK_RULES[kind].owed).toBeTypeOf("boolean");
      expect(["tick", "status", "never"]).toContain(WORK_RULES[kind].ends);
      expect(Object.keys(WORK_RULES[kind].shows).sort()).toEqual([
        "board",
        "lists",
        "planner",
        "today",
      ]);
    }
  });

  it("owes tasks and deeds, and not quests or series", () => {
    expect(WORK_RULES.tasks.owed).toBe(true);
    expect(WORK_RULES.deeds.owed).toBe(true);
    expect(WORK_RULES.quests.owed).toBe(false);
    expect(WORK_RULES.series.owed).toBe(false);
  });

  it("ends a task with a tick, a deed with a status, and the rest never", () => {
    expect(WORK_RULES.tasks.ends).toBe("tick");
    expect(WORK_RULES.deeds.ends).toBe("status");
    expect(WORK_RULES.quests.ends).toBe("never");
    expect(WORK_RULES.series.ends).toBe("never");
  });

  it("lists tasks everywhere but the board", () => {
    const item = row("Call", task);
    expect(showsOn(item, "lists")).toBe(true);
    expect(showsOn(item, "today")).toBe(true);
    expect(showsOn(item, "planner")).toBe(true);
    expect(showsOn(item, "board")).toBe(false);
  });

  it("lists deeds on the board and the planner, never the lists", () => {
    const item = row("Bench", deed);
    expect(showsOn(item, "board")).toBe(true);
    expect(showsOn(item, "planner")).toBe(true);
    expect(showsOn(item, "lists")).toBe(false);
    expect(showsOn(item, "today")).toBe(false);
  });

  it("reads the kind from the note, never from a status", () => {
    expect(kindOf(row("Call", task))).toBe("tasks");
    expect(kindOf(row("Bench", deed))).toBe("deeds");
    expect(kindOf(row("Broken", null))).toBeNull();
  });

  it("keeps an unreadable note reachable on the list surfaces only", () => {
    const broken = row("Broken", null);
    expect(showsOn(broken, "lists")).toBe(true);
    expect(showsOn(broken, "today")).toBe(true);
    expect(showsOn(broken, "board")).toBe(false);
    expect(showsOn(broken, "planner")).toBe(false);
  });
});
