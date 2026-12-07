import { describe, expect, it } from "vitest";
import type { TaskItem } from "@/types/task";
import {
  weekCells,
  weekDays,
  weekLayouts,
  weekRows,
  weekSlots,
} from "./week-body";

function task(name: string, due: string, completed?: string): TaskItem {
  const uri = `content://vault/Tasks/${name}.md`;
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    body: "",
    data: {
      kind: "[[tasks]]",
      created: "2026-10-01",
      due,
      "alert weight": "harsh",
      ...(completed ? { completed } : {}),
    },
  };
}

function quest(name: string, due: string, completed?: string): TaskItem {
  const uri = `content://vault/Dock/${name}.md`;
  return {
    id: uri,
    uri,
    fileName: `${name}.md`,
    name,
    text: "",
    body: "",
    data: {
      kind: "[[quests]]",
      created: "2026-10-01",
      due,
      "alert weight": "harsh",
      ...(completed ? { completed } : {}),
    },
  };
}

/** Monday 26 October 2026. The default week runs 26 October to 1 November. */
const monday = new Date(2026, 9, 26);
const thursday = new Date(2026, 9, 29);

describe("weekSlots", () => {
  const owed = (count: number) =>
    Array.from({ length: count }, (_, index) => task(`Owed ${index + 1}`, "2026-10-27"));
  const optional = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      quest(`Quest ${index + 1}`, "2026-10-27"),
    );

  it("draws owed tasks first, then quests", () => {
    const slots = weekSlots(owed(1), optional(1));

    expect(slots.chips.map((item) => item.name)).toEqual(["Owed 1", "Quest 1"]);
    expect(slots.hiddenOwed).toBe(0);
    expect(slots.hiddenQuests).toBe(0);
  });

  it("counts hidden owed tasks and leaves a ring for a hidden quest", () => {
    const slots = weekSlots(owed(3), optional(1));

    expect(slots.chips.map((item) => item.name)).toEqual(["Owed 1", "Owed 2"]);
    expect(slots.hiddenOwed).toBe(1);
    expect(slots.hiddenQuests).toBe(1);
  });

  it("counts no owed task when a quest takes the free slot", () => {
    const slots = weekSlots(owed(1), optional(3));

    expect(slots.chips.map((item) => item.name)).toEqual(["Owed 1", "Quest 1"]);
    expect(slots.hiddenOwed).toBe(0);
    expect(slots.hiddenQuests).toBe(2);
  });

  it("draws no more than two chips", () => {
    const slots = weekSlots(owed(8), optional(0));

    expect(slots.chips).toHaveLength(2);
    expect(slots.hiddenOwed).toBe(6);
  });
});

describe("weekDays", () => {
  it("lists the selected day's week from Monday to Sunday", () => {
    const days = weekDays({
      tasks: [],
      selected: thursday,
      today: monday,
      weekStart: "monday",
    });

    expect(days.map((day) => day.iso)).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
  });

  it("runs Sunday to Saturday when the week starts on Sunday", () => {
    const days = weekDays({
      tasks: [],
      selected: thursday,
      today: monday,
      weekStart: "sunday",
    });

    expect(days.map((day) => day.iso)).toEqual([
      "2026-10-25",
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
    ]);
  });

  it("marks today and the selected day", () => {
    const days = weekDays({
      tasks: [],
      selected: thursday,
      today: monday,
      weekStart: "monday",
    });

    expect(days.filter((day) => day.isToday).map((day) => day.iso)).toEqual(["2026-10-26"]);
    expect(days.filter((day) => day.isSelected).map((day) => day.iso)).toEqual(["2026-10-29"]);
  });

  it("puts each open task on its day in time order and leaves done ones out", () => {
    const tasks = [
      task("Evening", "2026-10-27T19:00"),
      task("Morning", "2026-10-27T08:00"),
      task("Done", "2026-10-27T09:00", "2026-10-27T09:30"),
      task("Saturday", "2026-10-31"),
    ];

    const days = weekDays({
      tasks,
      selected: monday,
      today: monday,
      weekStart: "monday",
    });

    expect(days[1].owed.map((item) => item.name)).toEqual(["Morning", "Evening"]);
    expect(days[5].owed.map((item) => item.name)).toEqual(["Saturday"]);
    expect(days[0].owed).toEqual([]);
  });

  it("splits a day's quests from its owed tasks", () => {
    const tasks = [
      task("Morning", "2026-10-27T08:00"),
      quest("Figure drawing", "2026-10-27T19:00"),
      quest("Pottery", "2026-10-27"),
    ];

    const days = weekDays({
      tasks,
      selected: monday,
      today: monday,
      weekStart: "monday",
    });

    expect(days[1].owed.map((item) => item.name)).toEqual(["Morning"]);
    expect(days[1].quests.map((item) => item.name)).toEqual([
      "Pottery",
      "Figure drawing",
    ]);
    expect(days[1].chips.map((item) => item.name)).toEqual([
      "Morning",
      "Pottery",
    ]);
    expect(days[1].hiddenQuests).toBe(1);
  });
});

describe("weekLayouts", () => {
  it("gives every day a cell in both layouts", () => {
    for (const geometry of Object.values(weekLayouts)) {
      expect(geometry.cells).toHaveLength(geometry.columns * geometry.rows);
      expect(new Set(geometry.cells)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    }
  });

  it("pairs the days in Spread and lays Saturday across the last row", () => {
    const rows = weekRows(weekLayouts.spread);

    expect(rows.map((row) => row.map((slot) => slot.day))).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
      [6],
    ]);
    expect(rows[3][0]).toEqual({ day: 6, span: 2, cell: 6 });
  });

  it("stacks the seven days in Rows", () => {
    const rows = weekRows(weekLayouts.rows);

    expect(rows.map((row) => row.map((slot) => slot.day))).toEqual([
      [0],
      [1],
      [2],
      [3],
      [4],
      [5],
      [6],
    ]);
  });

  it("gives Saturday's two Spread cells the same target", () => {
    const targets = ["sun", "mon", "tue", "wed", "thu", "fri", { iso: "sat" }];

    const cells = weekCells(weekLayouts.spread, targets);

    expect(cells.slice(0, 6)).toEqual(["sun", "mon", "tue", "wed", "thu", "fri"]);
    expect(cells[6]).toBe(targets[6]);
    expect(cells[7]).toBe(targets[6]);
  });
});
