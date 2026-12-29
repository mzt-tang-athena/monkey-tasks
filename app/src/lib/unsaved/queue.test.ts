import { describe, expect, it } from "vitest";
import { NOTHING_UNSAVED, lastToFail, report, type UnsavedEntry } from "./queue";

const entry = (key: string, failedAt: number, rest: Partial<UnsavedEntry> = {}): UnsavedEntry => ({
  key,
  failedAt,
  message: `${key} is not saved.`,
  actions: [{ label: "Discard", accessibilityLabel: `discard ${key}`, onPress: () => undefined }],
  ...rest,
});
const queueOf = (reports: [owner: string, entries: UnsavedEntry[]][]) =>
  reports.reduce((queue, [owner, entries]) => report(queue, owner, entries), NOTHING_UNSAVED);
const shown = (reports: [owner: string, entries: UnsavedEntry[]][]) => {
  const next = lastToFail(queueOf(reports));
  return next == null ? null : [next.entry.key, next.others];
};

describe("the unsaved message that shows", () => {
  it("is none with nothing unsaved", () => {
    expect(shown([])).toBeNull();
  });

  it.each([
    ["it is reported last", ["tasks", "notes"]],
    ["it is reported first", ["notes", "tasks"]],
  ])("is the last to fail, when %s", (_when, order) => {
    const entries: Record<string, UnsavedEntry[]> = {
      tasks: [entry("Call", 1), entry("Bins", 3)],
      notes: [entry("Idea", 2)],
    };
    expect(shown(order.map((owner) => [owner, entries[owner]]))).toEqual(["Bins", 2]);
  });

  it("stays when an older one is reported again", () => {
    expect(
      shown([
        ["tasks", [entry("Call", 1)]],
        ["notes", [entry("Idea", 2)]],
        ["tasks", [entry("Call", 1)]],
      ]),
    ).toEqual(["Idea", 1]);
  });

  it("gives way to the next when its owner drops it", () => {
    expect(
      shown([
        ["tasks", [entry("Call", 1), entry("Bins", 3)]],
        ["notes", [entry("Idea", 2)]],
        ["tasks", [entry("Call", 1)]],
      ]),
    ).toEqual(["Idea", 1]);
  });

  it("is never one that its own screen tells", () => {
    expect(
      shown([
        ["notes", [entry("Idea", 2, { onItsOwnScreen: true })]],
        ["tasks", [entry("Call", 1)]],
      ]),
    ).toEqual(["Call", 0]);
    expect(shown([["notes", [entry("Idea", 2, { onItsOwnScreen: true })]]])).toBeNull();
  });
});

describe("a report", () => {
  it("leaves the entries of every other owner", () => {
    const queue = queueOf([
      ["tasks", [entry("Call", 1)]],
      ["notes", [entry("Idea", 2)]],
      ["notes", []],
    ]);
    expect(Object.keys(queue)).toEqual(["tasks"]);
  });

  it("of nothing, from an owner with nothing, changes nothing", () => {
    const queue = queueOf([["tasks", [entry("Call", 1)]]]);
    expect(report(queue, "notes", [])).toBe(queue);
  });
});
