import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import { taskFaceHeight } from "./task-row-face";

function item(kind: string): TaskItem {
  return {
    id: "a",
    uri: "a",
    fileName: "a.md",
    name: "Open studio",
    text: "",
    body: "",
    data: {
      kind,
      created: "2020-01-01",
      "alert weight": "quiet",
      due: "2020-01-02",
    } as TaskItem["data"],
  };
}

describe("taskFaceHeight", () => {
  it("adds the overdue line for a late task", () => {
    expect(taskFaceHeight(item("[[tasks]]"))).toBe(
      taskFaceHeight(item("[[quests]]")) + 20,
    );
  });

  it("gives a past date-only quest no overdue line", () => {
    const bare = taskFaceHeight({
      ...item("[[quests]]"),
      data: { ...item("[[quests]]").data, due: undefined } as TaskItem["data"],
    });
    expect(taskFaceHeight(item("[[quests]]"))).toBe(bare);
  });
});
