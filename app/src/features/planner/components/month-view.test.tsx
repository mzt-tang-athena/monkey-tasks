import * as React from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { QuestFrontmatter, TaskFrontmatter } from "@mzt-tang-athena/schemas";
import type { TaskItem } from "@/types/task";
import { PlanDrag } from "@/features/planner/lib/plan-drag";
import { MonthView } from "./month-view";

function task(name: string, data: TaskFrontmatter): TaskItem {
  const uri = `content://vault/Tasks/${name}.md`;
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    body: "",
    data,
  };
}

function quest(name: string, data: QuestFrontmatter): TaskItem {
  const uri = `content://vault/Dock/${name}.md`;
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    body: "",
    data,
  };
}

/** The day cells carrying a dot, in grid order. */
function dottedCells(): string[] {
  return screen
    .getAllByRole("gridcell", { name: /^\w+day \d+/ })
    .filter((cell) => within(cell).queryByTestId("month-dot") != null)
    .map((cell) => cell.getAttribute("aria-label") ?? "");
}

function mount(tasks: TaskItem[]) {
  render(
    <PlanDrag.Root onDrop={() => undefined} renderGhost={() => null}>
      <MonthView
        viewMonth={new Date(2026, 9, 1)}
        today={new Date(2026, 9, 1)}
        tasks={tasks}
        picked={null}
        onPick={() => undefined}
        onSelectMonth={() => undefined}
      />
    </PlanDrag.Root>,
  );
}

describe("MonthView grid", () => {
  it("renders every day of the month as a cell", () => {
    mount([]);
    // October 2026 has 31 days. Blank cells pad the grid but take no
    // role, so only the days answer.
    expect(screen.getAllByRole("gridcell", { name: /^\w+day \d+/ })).toHaveLength(31);
  });

  it("buckets one recurring task onto several days", () => {
    // October 2026 starts on a Thursday, so the grid is the whole
    // month: a daily rule from the 21st dots the 21st through the 31st.
    mount([
      task("standup", {
        kind: "[[tasks]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-21",
        recurrence: "FREQ=DAILY",
      }),
    ]);

    expect(dottedCells()).toEqual([
      "Wednesday 21, 1 task",
      "Thursday 22, 1 task",
      "Friday 23, 1 task",
      "Saturday 24, 1 task",
      "Sunday 25, 1 task",
      "Monday 26, 1 task",
      "Tuesday 27, 1 task",
      "Wednesday 28, 1 task",
      "Thursday 29, 1 task",
      "Friday 30, 1 task",
      "Saturday 31, 1 task",
    ]);
  });

  it("keeps a non-recurring task on its own day", () => {
    mount([
      task("renew passport", {
        kind: "[[tasks]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-05",
      }),
    ]);

    expect(dottedCells()).toEqual(["Monday 5, 1 task"]);
  });

  it("draws one dot for owed tasks and one ring for quests, and names them apart", () => {
    mount([
      task("renew passport", {
        kind: "[[tasks]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-05",
      }),
      task("pay rent", {
        kind: "[[tasks]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-05",
      }),
      quest("draw", {
        kind: "[[quests]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-05",
      }),
    ]);

    const cell = screen.getByRole("gridcell", { name: "Monday 5, 2 tasks, 1 quest" });
    expect(within(cell).getAllByTestId("month-dot")).toHaveLength(1);
    expect(within(cell).getAllByTestId("month-ring")).toHaveLength(1);
  });

  it("rings a quest on its own day with no dot", () => {
    mount([
      quest("draw", {
        kind: "[[quests]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-05",
      }),
    ]);

    const cell = screen.getByRole("gridcell", { name: "Monday 5, 1 quest" });
    expect(within(cell).queryByTestId("month-dot")).toBeNull();
    expect(within(cell).getAllByTestId("month-ring")).toHaveLength(1);
  });

  it("never dots a done recurring task", () => {
    mount([
      task("standup", {
        kind: "[[tasks]]",
        created: "2026-10-01",
        "alert weight": "harsh",
        due: "2026-10-21",
        recurrence: "FREQ=DAILY",
        completed: "2026-10-21",
      }),
    ]);

    expect(dottedCells()).toEqual([]);
  });
});
