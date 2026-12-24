import { describe, expect, it } from "vitest";
import type { TaskItem, WorkData } from "@/types/task";
import { parseDailyNote } from "./format";
import {
  doneLog,
  keptTimeline,
  layoutOf,
  splitTimeline,
  timelineOf,
} from "./done";

const DAY = "2026-11-28";

type Fields = {
  kind?: "[[tasks]]" | "[[deeds]]" | "[[quests]]";
  created?: string;
  completed?: string | null;
  due?: string;
  status?: "[[done]]" | null;
};

function task(name: string, fields: Fields = {}, folder = "Dock"): TaskItem {
  const uri = `content://vault/${folder}/${name}.md`;
  const data = {
    kind: "[[tasks]]",
    created: "2026-11-20",
    "alert weight": "quiet",
    ...fields,
  } as WorkData;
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

const note = [
  "8:05",
  "- Woke up early",
  "",
  "16:20",
  "- Paid the water bill",
  "",
  "19:52",
  "- Went out for dessert",
].join("\n");

const blocks = parseDailyNote(note);

describe("doneLog", () => {
  it("reads a tick's time from completed", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T18:08" })],
      DAY,
    );
    expect(log.timed).toEqual([
      {
        id: "content://vault/Dock/Water the fern.md",
        name: "Water the fern",
        time: "18:08",
      },
    ]);
    expect(log.dateOnly).toEqual([]);
  });

  it("puts a date-only tick in the group", () => {
    const log = doneLog([task("Buy stamps", { completed: "2026-11-28" })], DAY);
    expect(log.dateOnly.map((row) => row.name)).toEqual(["Buy stamps"]);
    expect(log.timed).toEqual([]);
  });

  it("leaves another day's tick off the page", () => {
    const log = doneLog(
      [task("Fix bike light", { completed: "2026-11-27" })],
      DAY,
    );
    expect(log).toEqual({ timed: [], dateOnly: [] });
  });

  it("places a recurring note by its tick, not its name", () => {
    const row = task("Medication taken 2026-11-27", {
      completed: "2026-11-28T07:30",
    });
    expect(doneLog([row], DAY).timed.map((entry) => entry.time)).toEqual([
      "07:30",
    ]);
  });

  it("shows a ticked quest", () => {
    const row = task("Figure drawing", {
      kind: "[[quests]]",
      due: "2026-11-28T19:00",
      completed: "2026-11-28T19:12",
    });
    expect(doneLog([row], DAY).timed.map((entry) => entry.name)).toEqual([
      "Figure drawing",
    ]);
  });

  it("leaves a deed out, because a status ends it", () => {
    const row = task(
      "Finish the bench",
      { kind: "[[deeds]]", status: "[[done]]", completed: "2026-11-28" },
      "Deeds",
    );
    expect(doneLog([row], DAY)).toEqual({ timed: [], dateOnly: [] });
  });

  it("leaves an open task and a broken note out", () => {
    const broken: TaskItem = {
      id: "content://vault/Dock/Broken.md",
      uri: "content://vault/Dock/Broken.md",
      fileName: "Broken.md",
      name: "Broken",
      text: "",
      body: "",
      data: null,
      errors: ["a task note needs a created date"],
    };
    expect(doneLog([task("Call Mum"), broken], DAY)).toEqual({
      timed: [],
      dateOnly: [],
    });
  });

  it("shows one row for a note that a half-done move left twice", () => {
    const dock = task("Water the fern", { completed: "2026-11-28T18:08" });
    const old = task(
      "Water the fern",
      { completed: "2026-11-28T18:08" },
      "Tasks",
    );
    expect(doneLog([dock, old], DAY).timed).toHaveLength(1);
  });

  it("orders the timeline by the clock, then by name", () => {
    const log = doneLog(
      [
        task("Zucchini", { completed: "2026-11-28T09:00" }),
        task("Apples", { completed: "2026-11-28T09:00" }),
        task("Dentist", { completed: "2026-11-28T08:30" }),
      ],
      DAY,
    );
    expect(log.timed.map((row) => row.name)).toEqual([
      "Dentist",
      "Apples",
      "Zucchini",
    ]);
  });
});

describe("timelineOf", () => {
  it("puts a tick between the blocks around its time", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T18:08" })],
      DAY,
    );
    const items = timelineOf(blocks, log.timed);
    expect(items.map((item) => item.kind)).toEqual([
      "block",
      "block",
      "done",
      "block",
    ]);
    expect(items[2]).toEqual({
      kind: "done",
      row: expect.objectContaining({ name: "Water the fern", time: "18:08" }),
    });
  });

  it("keeps every block's place in the note", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T18:08" })],
      DAY,
    );
    const items = timelineOf(blocks, log.timed);
    const ordinals = items.flatMap((item) =>
      item.kind === "block" ? [item.ordinal] : [],
    );
    expect(ordinals).toEqual([0, 1, 2]);
  });

  it("puts a tick before the first block and after the last", () => {
    const log = doneLog(
      [
        task("Early", { completed: "2026-11-28T07:00" }),
        task("Late", { completed: "2026-11-28T22:00" }),
      ],
      DAY,
    );
    const items = timelineOf(blocks, log.timed);
    expect(items[0].kind).toBe("done");
    expect(items[items.length - 1].kind).toBe("done");
  });

  it("reads a tick after a block at the same minute", () => {
    const log = doneLog(
      [task("Same minute", { completed: "2026-11-28T16:20" })],
      DAY,
    );
    const items = timelineOf(blocks, log.timed);
    expect(items.map((item) => item.kind)).toEqual([
      "block",
      "block",
      "done",
      "block",
    ]);
  });
});

describe("timelineOf with a block out of order", () => {
  const late = parseDailyNote(
    [
      "8:05",
      "- Woke up early",
      "",
      "12:40",
      "- Ate oatmeal",
      "",
      "7:30",
      "- Added late in Obsidian",
      "",
      "16:20",
      "- Paid the water bill",
    ].join("\n"),
  );

  it("keeps the blocks in file order", () => {
    const items = timelineOf(late, []);
    expect(
      items.map((item) => (item.kind === "block" ? item.block.time : "tick")),
    ).toEqual(["8:05", "12:40", "7:30", "16:20"]);
  });

  it("puts a tick after the last block at or before its time", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T09:00" })],
      DAY,
    );
    const items = timelineOf(late, log.timed);
    expect(
      items.map((item) => (item.kind === "block" ? item.block.time : "tick")),
    ).toEqual(["8:05", "12:40", "7:30", "tick", "16:20"]);
  });

  it("leads the page with a tick before every block", () => {
    const log = doneLog(
      [task("Early", { completed: "2026-11-28T07:00" })],
      DAY,
    );
    const items = timelineOf(late, log.timed);
    expect(items[0].kind).toBe("done");
    expect(items[1]).toMatchObject({ kind: "block", ordinal: 0 });
  });

  it("keeps each block's ordinal as the note has it", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T09:00" })],
      DAY,
    );
    const ordinals = timelineOf(late, log.timed).flatMap((item) =>
      item.kind === "block" ? [item.ordinal] : [],
    );
    expect(ordinals).toEqual([0, 1, 2, 3]);
  });

  it("reads two ticks at one place in time order", () => {
    const log = doneLog(
      [
        task("Later", { completed: "2026-11-28T09:30" }),
        task("Sooner", { completed: "2026-11-28T09:00" }),
      ],
      DAY,
    );
    const names = timelineOf(late, log.timed).flatMap((item) =>
      item.kind === "done" ? [item.row.name] : [],
    );
    expect(names).toEqual(["Sooner", "Later"]);
  });
});

describe("splitTimeline", () => {
  const log = doneLog(
    [
      task("Early", { completed: "2026-11-28T10:00" }),
      task("Late", { completed: "2026-11-28T18:08" }),
    ],
    DAY,
  );
  const items = timelineOf(blocks, log.timed);

  it("splits around the block the field edits", () => {
    const { above, below } = splitTimeline(items, 1);
    expect(above.map((item) => item.kind)).toEqual(["block", "done"]);
    expect(below.map((item) => item.kind)).toEqual(["done", "block"]);
  });

  it("keeps every row when no field is open", () => {
    expect(splitTimeline(items, null)).toEqual({ above: items, below: [] });
  });

  it("keeps every row when the block is gone", () => {
    expect(splitTimeline(items, 9)).toEqual({ above: items, below: [] });
  });
});

describe("keptTimeline", () => {
  const log = doneLog(
    [
      task("Water the fern", { completed: "2026-11-28T18:08" }),
      task("Post the parcel", { completed: "2026-11-28T21:30" }),
    ],
    DAY,
  );
  const names = (items: ReturnType<typeof keptTimeline>) =>
    items.map((item) =>
      item.kind === "block" ? `block ${item.ordinal}` : item.row.name,
    );

  it("reads as the page did when the line opened", () => {
    const short = parseDailyNote("9:00\n- One line\n");
    const layout = layoutOf(timelineOf(short, log.timed));
    expect(names(keptTimeline(layout, short))).toEqual(
      names(timelineOf(short, log.timed)),
    );
  });

  it("puts a block the session wrote at the end, past every tick", () => {
    const short = parseDailyNote("9:00\n- One line\n");
    const layout = layoutOf(timelineOf(short, log.timed));
    const written = parseDailyNote("9:00\n- One line\n\n10:09\n- Read\n");
    expect(names(timelineOf(written, log.timed))).toEqual([
      "block 0",
      "block 1",
      "Water the fern",
      "Post the parcel",
    ]);
    expect(names(keptTimeline(layout, written))).toEqual([
      "block 0",
      "Water the fern",
      "Post the parcel",
      "block 1",
    ]);
  });

  it("keeps a block's ordinal and text as the note reads now", () => {
    const short = parseDailyNote("9:00\n- One line\n");
    const layout = layoutOf(timelineOf(short, log.timed));
    const edited = parseDailyNote("9:00\n- One line, longer\n");
    const first = keptTimeline(layout, edited)[0];
    expect(first.kind === "block" && first.block.entries[0].text).toBe(
      "One line, longer",
    );
  });

  it("keeps each place on the block that shares its lines when another app edits both", () => {
    const two = parseDailyNote("9:00\n- coffee\n- walk\n\n9:00\n- tea\n");
    const layout = layoutOf(timelineOf(two, []));
    const swapped = parseDailyNote("9:00\n- tea\n- cake\n\n9:00\n- coffee\n- walk\n- dog\n");
    expect(
      keptTimeline(layout, swapped).map((item) => item.kind === "block" && item.block.raw),
    ).toEqual(["9:00\n- coffee\n- walk\n- dog", "9:00\n- tea\n- cake"]);
  });

  it("drops a place whose block is gone", () => {
    const layout = layoutOf(timelineOf(blocks, []));
    const fewer = parseDailyNote("8:05\n- Woke up early\n");
    expect(names(keptTimeline(layout, fewer))).toEqual(["block 0"]);
  });

  it("settles by itself once the layout is dropped", () => {
    const written = parseDailyNote("9:00\n- One line\n\n10:09\n- Read\n");
    expect(names(timelineOf(written, log.timed)).slice(-2)).toEqual([
      "Water the fern",
      "Post the parcel",
    ]);
  });
});

describe("a kept layout while another app writes", () => {
  const raws = (items: ReturnType<typeof keptTimeline>) =>
    items.map((item) =>
      item.kind === "block" ? item.block.raw : `done ${item.row.name}`,
    );
  const layoutOfNote = (text: string, timed = doneLog([], DAY).timed) =>
    layoutOf(timelineOf(parseDailyNote(text), timed));

  it("keeps every block above the one another app added", () => {
    const layout = layoutOfNote("8:00\n- One\n\n9:00\n- Two\n");
    const after = parseDailyNote("7:00\n- Zero\n\n8:00\n- One\n\n9:00\n- Two\n");
    expect(raws(keptTimeline(layout, after))).toEqual([
      "8:00\n- One",
      "9:00\n- Two",
      "7:00\n- Zero",
    ]);
  });

  it("keeps the ticks above the line in place too", () => {
    const log = doneLog(
      [task("Water the fern", { completed: "2026-11-28T21:30" })],
      DAY,
    );
    const layout = layoutOfNote("8:00\n- One\n", log.timed);
    const after = parseDailyNote("7:00\n- Zero\n\n8:00\n- One\n");
    expect(raws(keptTimeline(layout, after))).toEqual([
      "8:00\n- One",
      "done Water the fern",
      "7:00\n- Zero",
    ]);
  });

  it("keeps a block's place when the session edits it", () => {
    const layout = layoutOfNote("8:00\n- One\n\n9:00\n- Two\n");
    const after = parseDailyNote("8:00\n- One, longer\n\n9:00\n- Two\n");
    expect(raws(keptTimeline(layout, after))).toEqual([
      "8:00\n- One, longer",
      "9:00\n- Two",
    ]);
  });

  it("keeps a block's place when another app edits it", () => {
    const layout = layoutOfNote("8:00\n- One\n\n9:00\n- Two\n");
    const after = parseDailyNote("8:00\n- One\n- Written by Obsidian\n\n9:00\n- Two\n");
    expect(raws(keptTimeline(layout, after))).toEqual([
      "8:00\n- One\n- Written by Obsidian",
      "9:00\n- Two",
    ]);
  });

  it("leaves the place of a block another app deleted", () => {
    const layout = layoutOfNote("8:00\n- One\n\n9:00\n- Two\n");
    expect(raws(keptTimeline(layout, parseDailyNote("9:00\n- Two\n")))).toEqual([
      "9:00\n- Two",
    ]);
  });

  it("keeps two blocks in one minute apart when another joins them", () => {
    const layout = layoutOfNote("8:05\n- a\n\n8:05\n- b\n");
    const after = parseDailyNote("8:05\n- zero\n\n8:05\n- a\n\n8:05\n- b\n");
    expect(raws(keptTimeline(layout, after))).toEqual([
      "8:05\n- a",
      "8:05\n- b",
      "8:05\n- zero",
    ]);
  });
});
