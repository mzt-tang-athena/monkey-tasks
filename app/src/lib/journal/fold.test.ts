import { describe, expect, it } from "vitest";
import type { TaskItem, WorkData } from "@/types/task";
import { doneLog, timelineOf, type DoneTask } from "./done";
import {
  foldTimeline,
  NO_TURNS,
  runOf,
  turnRun,
  type DoneRun,
  type PageItem,
  type Turns,
} from "./fold";
import { parseDailyNote } from "./format";

const DAY = "2026-11-28";

const tick = (name: string, time: string | null): DoneTask => ({ id: name, name, time });

const ticks = (...times: string[]) =>
  times.map((time, index) => tick("abcdefghij"[index], time));

const fold = (rows: DoneTask[], note = "", turns: Turns = NO_TURNS) =>
  foldTimeline(timelineOf(parseDailyNote(note), rows), turns);

const shape = (items: PageItem[]) =>
  items.map((item) => {
    switch (item.kind) {
      case "block":
        return item.block.time;
      case "done":
        return item.row.name;
      case "run":
        return `${item.run.open ? "open" : "shut"} ${item.run.rows.map((row) => row.name).join("")}`;
    }
  });

const runs = (items: PageItem[]): DoneRun[] =>
  items.flatMap((item) => (item.kind === "run" ? [item.run] : []));

describe("foldTimeline", () => {
  it("leaves 3 quick ticks as they are", () => {
    expect(shape(fold(ticks("14:00", "14:05", "14:10")))).toEqual(["a", "b", "c"]);
  });

  it("folds 4 quick ticks into one line", () => {
    expect(shape(fold(ticks("14:00", "14:05", "14:10", "14:15")))).toEqual(["shut abcd"]);
  });

  it("joins ticks exactly 30 minutes apart, however long the run", () => {
    expect(shape(fold(ticks("09:00", "09:30", "10:00", "10:30", "11:00")))).toEqual([
      "shut abcde",
    ]);
  });

  it("splits ticks 31 minutes apart", () => {
    expect(
      shape(fold(ticks("09:00", "09:10", "09:20", "09:30", "10:01", "10:02"))),
    ).toEqual(["shut abcd", "e", "f"]);
  });

  it("folds ticks that share a minute", () => {
    expect(shape(fold(ticks("09:00", "09:00", "09:00", "09:00")))).toEqual(["shut abcd"]);
  });

  it("splits at a line written between two ticks", () => {
    const rows = ticks("09:00", "09:10", "09:20", "09:30", "09:40", "09:50", "10:00");
    expect(shape(fold(rows, "9:35\n- Tea\n"))).toEqual(["shut abcd", "9:35", "e", "f", "g"]);
    expect(shape(fold(rows, "9:15\n- Tea\n"))).toEqual(["a", "b", "9:15", "shut cdefg"]);
  });

  it("starts a new run at midnight", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const times = ["27T23:40", "27T23:50", "27T23:55", "28T00:05", "28T00:10", "28T00:15"];
    const tasks = names.map(
      (name, index): TaskItem => ({
        id: name,
        uri: name,
        fileName: `${name}.md`,
        name,
        text: "",
        body: "",
        data: {
          kind: "[[tasks]]",
          created: "2026-11-20",
          "alert weight": "quiet",
          completed: `2026-11-${times[index]}`,
        } as WorkData,
      }),
    );
    expect(shape(fold(doneLog(tasks, "2026-11-27").timed))).toEqual(["a", "b", "c"]);
    expect(shape(fold(doneLog(tasks, DAY).timed))).toEqual(["d", "e", "f"]);
  });
});

describe("a run the reader turned", () => {
  const rows = ticks("09:00", "09:25", "09:50", "10:15");
  const opened = turnRun(NO_TURNS, runs(fold(rows))[0]);

  it("opens, and closes again", () => {
    expect(shape(fold(rows, "", opened))).toEqual(["open abcd"]);
    const closed = turnRun(opened, runs(fold(rows, "", opened))[0]);
    expect(shape(fold(rows, "", closed))).toEqual(["shut abcd"]);
  });

  it("stays open and whole when an untick leaves a wider gap", () => {
    const left = rows.filter((row) => row.name !== "c");
    expect(shape(fold(left, "", opened))).toEqual(["open abd"]);
  });

  it("keeps its key when the first tick goes", () => {
    const [before] = runs(fold(rows, "", opened));
    const [after] = runs(fold(rows.slice(1), "", opened));
    expect(after.key).toBe(before.key);
    const closed = turnRun(opened, after);
    expect(runs(fold(rows.slice(1), "", closed))[0].key).toBe(before.key);
  });

  it("still closes when fewer than 4 are left", () => {
    const left = rows.slice(0, 2);
    const closed = turnRun(opened, runs(fold(left, "", opened))[0]);
    expect(shape(fold(left, "", closed))).toEqual(["shut ab"]);
  });

  it("goes with its last tick", () => {
    expect(fold([], "", opened)).toEqual([]);
  });

  it("takes a new tick and stays open", () => {
    expect(shape(fold([...rows, tick("e", "10:30")], "", opened))).toEqual(["open abcde"]);
  });

  it("leaves another run folded", () => {
    const both = [...rows, ...["12:00", "12:01", "12:02", "12:03"].map((time, index) => tick("wxyz"[index], time))];
    expect(shape(fold(both, "", opened))).toEqual(["open abcd", "shut wxyz"]);
  });

  it("gives each part its own key when a line lands inside it", () => {
    const parts = runs(fold(rows, "9:30\n- Tea\n", opened));
    expect(parts.map((run) => run.open)).toEqual([true, true]);
    expect(new Set(parts.map((run) => run.key)).size).toBe(2);
    const turned = turnRun(opened, parts[1]);
    expect(shape(fold(rows, "9:30\n- Tea\n", turned))).toEqual(["open ab", "9:30", "shut cd"]);
  });
});

describe("runOf for ticks with no time", () => {
  const dated = (count: number) =>
    Array.from({ length: count }, (_, index) => tick(`task ${index}`, null));

  it("folds at 4, whatever the gap", () => {
    expect(runOf(dated(3), NO_TURNS)).toBeNull();
    expect(runOf(dated(4), NO_TURNS)).toMatchObject({ open: false });
  });

  it("has no run for an empty day", () => {
    expect(runOf([], NO_TURNS)).toBeNull();
  });
});
