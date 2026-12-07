import { describe, expect, it } from "vitest";
import type {
  DeedFrontmatter,
  QuestFrontmatter,
  TaskFrontmatter,
  WorkKind,
} from "@monkey-tasks/schemas";
import type { TaskItem, WorkData } from "@/types/task";
import { WORK_RULES, isOptional, keepsRow, kindOf, showsOn } from "./work-rules";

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

const quest: QuestFrontmatter = {
  kind: "[[quests]]",
  created: "2026-10-20",
  due: "2026-10-28",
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

  it("lists a quest in the planner and Today, never a list or the board", () => {
    const item = row("Draw", quest);
    expect(showsOn(item, "planner")).toBe(true);
    expect(showsOn(item, "today")).toBe(true);
    expect(showsOn(item, "lists")).toBe(false);
    expect(showsOn(item, "board")).toBe(false);
  });

  it("keeps a row for a kind that shows somewhere, and none for a series", () => {
    expect(keepsRow("tasks")).toBe(true);
    expect(keepsRow("deeds")).toBe(true);
    expect(keepsRow("quests")).toBe(true);
    expect(keepsRow("series")).toBe(false);
    expect(keepsRow(null)).toBe(true);
  });

  it("asks owed versus optional one way", () => {
    expect(isOptional(row("Call", task))).toBe(false);
    expect(isOptional(row("Bench", deed))).toBe(false);
    expect(isOptional(row("Draw", quest))).toBe(true);
    expect(isOptional(row("Broken", null))).toBe(false);
  });

  it("reads the kind from the note, never from a status", () => {
    expect(kindOf(row("Call", task))).toBe("tasks");
    expect(kindOf(row("Bench", deed))).toBe("deeds");
    expect(kindOf(row("Draw", quest))).toBe("quests");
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
