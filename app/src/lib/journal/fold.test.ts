import { describe, expect, it } from "vitest";
import type { TaskItem, WorkData } from "@/types/task";
import { doneLog, timelineOf, type DoneTask } from "./done";
import { foldTimeline, NO_FOLDS, turnFold, type Folds, type PageItem } from "./fold";
import { parseDailyNote } from "./format";

const DAY = "2026-11-28";

const tick = (name: string, time: string | null): DoneTask => ({ id: name, name, time });

const ticks = (...times: string[]) =>
  times.map((time, index) => tick("abcdefghij"[index], time));

const draw = (rows: DoneTask[], note = "", folds: Folds = NO_FOLDS) =>
  foldTimeline(timelineOf(parseDailyNote(note), rows), folds);

const shape = ({ page }: { page: PageItem[] }) =>
  page.map((item) => {
    switch (item.kind) {
      case "block":
        return item.block.time;
      case "done":
        return item.row.name;
      case "run":
        return `${item.run.open ? "open" : "shut"} ${item.run.rows.map((row) => row.name).join("")}`;
    }
  });

const keys = ({ page }: { page: PageItem[] }) =>
  page.flatMap((item) => (item.kind === "run" ? [item.run.key] : []));

const tap = (drawn: ReturnType<typeof draw>, run = 0) => turnFold(drawn.folds, keys(drawn)[run]);

describe("foldTimeline", () => {
  it("leaves 3 quick ticks as they are", () => {
    expect(shape(draw(ticks("14:00", "14:05", "14:10")))).toEqual(["a", "b", "c"]);
  });

  it("folds 4 quick ticks into one line", () => {
    expect(shape(draw(ticks("14:00", "14:05", "14:10", "14:15")))).toEqual(["shut abcd"]);
  });

  it("joins ticks exactly 30 minutes apart, however long the run", () => {
    expect(shape(draw(ticks("09:00", "09:30", "10:00", "10:30", "11:00")))).toEqual([
      "shut abcde",
    ]);
  });

  it("splits ticks 31 minutes apart", () => {
    expect(
      shape(draw(ticks("09:00", "09:10", "09:20", "09:30", "10:01", "10:02"))),
    ).toEqual(["shut abcd", "e", "f"]);
  });

  it("folds ticks that share a minute", () => {
    expect(shape(draw(ticks("09:00", "09:00", "09:00", "09:00")))).toEqual(["shut abcd"]);
  });

  it("splits at a line written between two ticks", () => {
    const rows = ticks("09:00", "09:10", "09:20", "09:30", "09:40", "09:50", "10:00");
    expect(shape(draw(rows, "9:35\n- Tea\n"))).toEqual(["shut abcd", "9:35", "e", "f", "g"]);
    expect(shape(draw(rows, "9:15\n- Tea\n"))).toEqual(["a", "b", "9:15", "shut cdefg"]);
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
    expect(shape(draw(doneLog(tasks, "2026-11-27").timed))).toEqual(["a", "b", "c"]);
    expect(shape(draw(doneLog(tasks, DAY).timed))).toEqual(["d", "e", "f"]);
  });

  it("folds ticks that hold a date alone at 4", () => {
    const dated = ["a", "b", "c", "d"].map((name) => tick(name, null));
    expect(shape(draw(dated.slice(0, 3)))).toEqual(["a", "b", "c"]);
    expect(shape(draw(dated))).toEqual(["shut abcd"]);
  });
});

describe("a line the page has drawn", () => {
  const rows = ticks("09:00", "09:25", "09:50", "10:15");
  const closed = draw(rows);
  const opened = draw(rows, "", tap(closed));
  const without = (...names: string[]) => rows.filter((row) => !names.includes(row.name));

  it("opens on a tap, and closes on another", () => {
    expect(shape(opened)).toEqual(["open abcd"]);
    expect(shape(draw(rows, "", tap(opened)))).toEqual(["shut abcd"]);
  });

  it("holds the same stretch when nothing changed", () => {
    expect(draw(rows, "", opened.folds).folds).toBe(opened.folds);
  });

  it("stays whole when an untick leaves a wider gap", () => {
    expect(shape(draw(without("c"), "", opened.folds))).toEqual(["open abd"]);
  });

  it("stays a line with 2 ticks left, tapped or not", () => {
    expect(shape(draw(without("c", "d"), "", opened.folds))).toEqual(["open ab"]);
    expect(shape(draw(without("c", "d"), "", closed.folds))).toEqual(["shut ab"]);
  });

  it("keeps its key when its first tick goes and when an earlier one joins", () => {
    expect(keys(draw(without("a"), "", closed.folds))).toEqual(keys(closed));
    const earlier = draw([tick("z", "08:40"), ...rows], "", closed.folds);
    expect(shape(earlier)).toEqual(["shut zabcd"]);
    expect(keys(earlier)).toEqual(keys(closed));
  });

  it("opens again when all its ticks go and come back", () => {
    const empty = draw([], "", opened.folds);
    expect(shape(empty)).toEqual([]);
    expect(shape(draw(rows, "", empty.folds))).toEqual(["open abcd"]);
  });

  it("takes a new tick and keeps it once older ticks go", () => {
    const more = [...rows, tick("e", "10:30"), tick("f", "10:45")];
    const joined = draw(more, "", opened.folds);
    expect(shape(joined)).toEqual(["open abcdef"]);
    const left = more.filter((row) => !["c", "d"].includes(row.name));
    expect(shape(draw(left, "", joined.folds))).toEqual(["open abef"]);
  });

  it("lets a tick go that is ticked again outside it", () => {
    const again = [...without("b"), tick("b", "13:00")];
    expect(shape(draw(again, "", opened.folds))).toEqual(["open acd", "b"]);
  });

  it("takes a tick back at either end after an untick left it short", () => {
    const wide = ticks("09:00", "09:30", "10:00", "10:30", "11:00");
    const open = draw(wide, "", tap(draw(wide)));
    const short = draw([wide[2]], "", open.folds);
    expect(shape(short)).toEqual(["open c"]);
    expect(shape(draw([wide[0], wide[2], wide[4]], "", short.folds))).toEqual(["open ace"]);
  });

  it("takes a new tick, and never a loose one beside it", () => {
    const beside = tick("w", "11:10");
    for (const line of [closed, opened]) {
      const [drawn] = shape(line);
      const both = draw([...rows, beside], "", line.folds);
      expect(shape(both)).toEqual([drawn, "w"]);
      const bridged = draw([...rows, tick("e", "10:45"), beside], "", both.folds);
      expect(shape(bridged)).toEqual([`${drawn}e`, "w"]);
    }
  });

  it("leaves another line folded, and never merges with it", () => {
    const later = ["11:00", "11:01", "11:02", "11:03"].map((time, at) => tick("wxyz"[at], time));
    const both = draw([...rows, ...later], "", opened.folds);
    expect(shape(both)).toEqual(["open abcd", "shut wxyz"]);
    const bridged = draw([...rows, tick("e", "10:40"), ...later], "", both.folds);
    expect(shape(bridged)).toEqual(["open abcde", "shut wxyz"]);
    expect(keys(bridged)).toEqual(keys(both));
  });

  it("splits at a synced line into parts that open and close alone", () => {
    const note = "9:30\n- Tea\n";
    const parts = draw(rows, note, opened.folds);
    expect(shape(parts)).toEqual(["open ab", "9:30", "open cd"]);
    expect(keys(parts)[0]).toBe(keys(opened)[0]);
    expect(new Set(keys(parts)).size).toBe(2);
    expect(shape(draw(rows, note, tap(parts, 1)))).toEqual(["open ab", "9:30", "shut cd"]);
  });
});

describe("loose ticks the page has drawn", () => {
  const three = ticks("09:00", "09:10", "09:20");
  const seen = draw(three);

  it("stay loose when more ticks join them, and fold on the next visit", () => {
    const more = [tick("z", "08:50"), ...three, tick("d", "09:25"), tick("e", "09:30")];
    expect(shape(draw(more, "", seen.folds))).toEqual(["z", "a", "b", "c", "d", "e"]);
    expect(shape(draw(more))).toEqual(["shut zabcde"]);
  });

  it("stay loose on both sides of a synced line", () => {
    const more = [...three, tick("d", "09:25"), tick("e", "09:30")];
    const parts = draw(more, "9:05\n- Tea\n", seen.folds);
    expect(shape(parts)).toEqual(["a", "9:05", "b", "c", "d", "e"]);
  });

  it("leave 4 ticks that arrive together elsewhere to fold", () => {
    const later = ["11:00", "11:01", "11:02", "11:03"].map((time, at) => tick("wxyz"[at], time));
    const both = draw([...three, ...later], "", seen.folds);
    expect(shape(both)).toEqual(["a", "b", "c", "shut wxyz"]);
  });
});
