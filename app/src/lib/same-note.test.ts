import { describe, expect, it } from "vitest";
import { sameNoteBetween, type SeenNote } from "./same-note";

const DAY = "2026-10-20";
const MINUTE = "2026-10-20T09:00";
const SECOND = "2026-10-20T09:00:15";

const note = (name: string, created: string, ...lines: string[]): SeenNote => ({
  uri: `Tasks/${name}.md`,
  text: ["---", 'kind: "[[tasks]]"', `created: ${created}`, "---", "", ...lines, ""].join("\n"),
});
const titled = (created: string, title: string, ...lines: string[]) =>
  note("Call", `${created}\ntitle: ${title}`, ...lines);
const at = (name: string, { text }: SeenNote): SeenNote => ({ uri: `Tasks/${name}.md`, text });
const isSameNote = (then: SeenNote[], now: SeenNote[]) => sameNoteBetween(then, now)(then[0], now[0]);

describe("sameNoteBetween", () => {
  const ring = note("Call", DAY, "Ring Mum.", "Ask about Sunday.");

  it.each([
    ["holds the same text", ring, ring],
    ["keeps one of two lines", ring, note("Call", DAY, "Ring Mum.", "Ask about Monday.")],
    ["has its one line rewritten", note("Call", DAY, "Ring Mum."), note("Call", DAY, "Ring Dad.")],
    [
      "has its title and its one line rewritten",
      titled(DAY, "Call", "Ring Mum."),
      titled(DAY, "Call Dad", "Ring Dad."),
    ],
    [
      "names the same minute and keeps its title alone",
      titled(MINUTE, "Call", "Ring Mum.", "Ask about Sunday."),
      titled(MINUTE, "Call", "Ring Dad.", "Ask about Monday."),
    ],
    [
      "names the same second, with every line rewritten",
      note("Call", SECOND, "Ring Mum.", "Ask about Sunday."),
      note("Call", SECOND, "Ring Dad.", "Ask about Monday."),
    ],
    ["has its day in quotes", ring, note("Call", `"${DAY}"`, "Ring Mum.", "Ask about Sunday.")],
    ["ends its lines another way", ring, at("Call", { uri: "", text: ring.text.replace(/\n/g, "\r\n") })],
    ["gains a byte order mark", ring, at("Call", { uri: "", text: `\uFEFF${ring.text}` })],
    ["turns its properties around", ring, at("Call", { uri: "", text: ring.text.replace(/(kind: .*\n)(created: .*\n)/, "$2$1") })],
    [
      "writes its minute with seconds",
      note("Call", MINUTE, "Ring Mum.", "Ask about Sunday."),
      note("Call", `${MINUTE}:00`, "Ring Mum.", "Ask about Sunday."),
    ],
    ["has a property that no task can hold", ring, note("Call", `${DAY}\ndue: 2026-1`, "Ring Mum.", "Ask about Sunday.")],
    [
      "has every box ticked",
      note("Call", DAY, "- [ ] gather", "  * [ ] pack", "1. [ ] send"),
      note("Call", DAY, "- [x] gather", "  * [X] pack", "1. [x] send"),
    ],
  ])("is true for a note that %s", (_what, before, now) => {
    expect(isSameNote([before], [now])).toBe(true);
  });

  it.each([
    [
      "names the same minute with zero seconds, and keeps none of two lines",
      note("Call", `${MINUTE}:00`, "Ring Mum.", "Ask about Sunday."),
      note("Call", `${MINUTE}:00`, "Ring Dad.", "Ask about Monday."),
    ],
    ["names another day", ring, note("Call", "2026-10-21", "Ring Mum.", "Ask about Sunday.")],
    ["keeps none of two lines on the same day", ring, note("Call", DAY, "Plumber.", "Kitchen tap.")],
    [
      "starts the ticked list over",
      note("Call", DAY, "- [x] gather", "- [x] send"),
      note("Call", DAY, "- [ ] gather", "- [ ] send"),
    ],
    [
      "keeps the title alone on the same day",
      titled(DAY, "Call", "Ring Mum.", "Ask about Sunday."),
      titled(DAY, "Call", "Plumber.", "Kitchen tap."),
    ],
  ])("is false for a note that %s", (_what, before, now) => {
    expect(isSameNote([before], [now])).toBe(false);
  });

  it("is false when a newcomer of that day keeps as many of the lines", () => {
    const now = note("Call", DAY, "Ring Mum.", "Kitchen tap.");

    expect(isSameNote([ring], [now, at("Call Mum", ring)])).toBe(false);
    expect(isSameNote([ring], [now, note("Milk", DAY, "Oat.")])).toBe(true);
    expect(isSameNote([ring], [now, note("Milk", "2026-10-21", "Ring Mum.", "Ask about Sunday.")])).toBe(true);
  });

  it.each([
    ["its kind", /kind: .*\n/g],
    ["its empty lines", /\n(?=\n|$)/g],
  ])("is true for a note that lost %s beside a newcomer of that day", (_what, gone) => {
    const now = { ...ring, text: ring.text.replace(gone, "") };

    expect(isSameNote([ring], [now, note("Milk", DAY, "Oat.")])).toBe(true);
  });

  it("is true for a note that left its list beside a newcomer of that day on that list", () => {
    const listed = (name: string, list: string, ...lines: string[]) =>
      note(name, `${DAY}\nlist: "[[${list}]]"`, ...lines);
    const then = listed("Call", "Work", "Ring Mum.", "Ask about Sunday.");
    const now = [
      listed("Call", "Later", "Ring Mum.", "Ask about Sunday."),
      listed("Milk", "Work", "Oat."),
    ];

    expect(isSameNote([then], now)).toBe(true);
  });

  describe("beside another task made from one template on that day", () => {
    const call = note("Call", DAY, "- [ ] gather", "- [ ] send", "Ring Mum.");
    const bins = note("Bins", DAY, "- [ ] gather", "- [ ] send", "Green one.");
    const edited = (each: SeenNote) => ({ ...each, text: each.text.replace("[ ] gather", "[x] gather") });
    const rewritten = (each: SeenNote) => ({ ...each, text: each.text.replace(/\n.*\n$/, "\nNew.\n") });

    it.each([
      ["took the name of a deleted one", [at("Call", bins)]],
      ["took the name after an edit", [at("Call", edited(bins))]],
      ["took the name and lost its own line", [at("Call", rewritten(bins))]],
      ["swapped names with it", [at("Call", bins), at("Bins", call)]],
      ["swapped names with it, and both changed", [at("Call", edited(bins)), at("Bins", edited(call))]],
    ])("is false when that task %s", (_what, now) => {
      expect(isSameNote([call, bins], now)).toBe(false);
    });

    it.each([
      ["stays as it was", bins],
      ["changes too", edited(bins)],
      ["changes its own line", rewritten(bins)],
    ])("is true for an edit while that task %s", (_what, other) => {
      expect(isSameNote([call, bins], [edited(call), other])).toBe(true);
    });

    const fresh = note("Call", DAY, "- [ ] gather", "- [ ] send", "Oat.");
    const ticked = (each: SeenNote) => ({ ...each, text: each.text.replaceAll("[ ]", "[x]") });
    const changed = (each: SeenNote) => ({ ...each, text: each.text.replace(/- .*/g, "$& today") });

    it.each([
      ["as it was", call],
      ["with its boxes ticked", ticked(call)],
      ["with its steps changed", changed(call)],
      ["with one step changed", { ...call, text: call.text.replace("send", "post") }],
    ])("is false when a new one took the name and the task left %s", (_what, left) => {
      expect(isSameNote([call, bins], [fresh, bins, at("Call Mum", left)])).toBe(false);
    });

    it("is true for a task with its boxes ticked beside a new one", () => {
      expect(isSameNote([call, bins], [ticked(call), bins, at("Milk", fresh)])).toBe(true);
    });

    it("is true for an edit while that task goes", () => {
      expect(isSameNote([call, bins], [edited(call)])).toBe(true);
    });

    it("is true for two tasks with one text that both change in place", () => {
      const twin = at("Bins", call);

      expect(isSameNote([call, twin], [edited(call), rewritten(twin)])).toBe(true);
    });
  });
});
