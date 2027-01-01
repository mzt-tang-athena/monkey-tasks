import { AxeBuilder } from "@axe-core/playwright";
import { expect, pauseClock, test } from "../fixtures";
import type { Locator, Page } from "@playwright/test";
import { completedNotes } from "../data";
import {
  failNextCreate,
  failNextWrite,
  noteText,
  putNote,
  returnToTab,
  slowVault,
} from "../vault";

/**
 * The Journal tab on the web build: today's note as a page you write
 * on. A tap opens a line, Return saves it, and the keyboard going down
 * saves the rest (ADR 20261127-journal-tap-to-write). The page now
 * rewrites lines, so every write is read back byte for byte.
 *
 * Today's ticks join the page from the task store, never from the
 * note: a tick with a time sits in the timeline, and a tick with a
 * date alone sits in "Done today".
 */

const journalPath = "Journal/Daily/2026-10-26.md";

async function openJournal(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await expect(page.getByTestId("journal-screen")).toBeVisible();
  // The done log moves the lines when it lands. The page can still be
  // scrolling after this, so measure through a locator, not a box.
  await expect(
    page.getByTestId(`journal-done:${completedNotes.timed}`),
  ).toBeVisible();
}

async function tapPage(page: Page) {
  await page.getByRole("button", { name: "Tap to write" }).click();
  const field = page.getByLabel("journal line");
  await expect(field).toBeVisible();
  return field;
}

/** A tap outside the page ends the session, as the keyboard going down
    does on a phone. */
async function leave(page: Page) {
  await page.getByText("October 2026").click();
  await expect(page.getByLabel("journal line")).toHaveCount(0);
}

/** The note once it holds `text`. Reads race the write, so poll. */
async function expectNote(page: Page, text: string) {
  await expect.poll(() => noteText(page, journalPath)).toContain(text);
}

/** The lines that differ between two notes, for a byte check. */
function changedLines(before: string, after: string): string[] {
  const from = before.split("\n");
  const to = after.split("\n");
  if (from.length !== to.length) {
    return [`line count ${from.length} to ${to.length}`];
  }
  return to.filter((line, index) => line !== from[index]);
}

test("the bar opens today's note as a ruled page", async ({ page }) => {
  await openJournal(page);

  await expect(page.getByText("Monday 26")).toBeVisible();
  await expect(page.getByText("Woke up early, before the alarm")).toBeVisible();
  await expect(
    page.getByText("Went out for dessert with others"),
  ).toBeVisible();
  await expect(page.getByText("8:05", { exact: true })).toBeVisible();
  await expect(page.getByText("19:52", { exact: true })).toBeVisible();

  // A food bullet shows its prefix as a label and hides the marker.
  await expect(page.getByText("oatmeal", { exact: true })).toBeVisible();
  await expect(page.getByText("#food", { exact: true })).toHaveCount(0);
  await expect(page.getByText("#protein", { exact: true })).toBeVisible();
});

test("a tick at 18:08 sits between the blocks around it", async ({ page }) => {
  await openJournal(page);
  const tick = page.getByTestId(`journal-done:${completedNotes.timed}`);
  await expect(tick).toBeVisible();
  await expect(tick).toContainText("18:08");
  await expect(tick.getByTestId("icon:check")).toBeVisible();

  const before = await page.getByText("16:20", { exact: true }).boundingBox();
  const at = await tick.boundingBox();
  const after = await page.getByText("19:52", { exact: true }).boundingBox();
  expect(at!.y).toBeGreaterThan(before!.y);
  expect(at!.y).toBeLessThan(after!.y);

  // Muted, so it reads as a log line beside the writing.
  const muted = await tick
    .getByText(completedNotes.timed)
    .evaluate((el) => getComputedStyle(el).color);
  const ink = await page
    .getByText("Woke up early, before the alarm")
    .evaluate((el) => getComputedStyle(el).color);
  expect(muted).not.toBe(ink);
});

test("a date-only tick sits in Done today under the day's title", async ({
  page,
}) => {
  await openJournal(page);
  const group = page.getByTestId("journal-done-today");
  await expect(group).toBeVisible();
  await expect(group).toContainText("Done today");
  await expect(
    group.getByTestId(`journal-done:${completedNotes.dated}`),
  ).toBeVisible();

  const title = await page
    .getByRole("heading", { name: "Monday 26" })
    .boundingBox();
  const box = await group.boundingBox();
  expect(box!.y).toBeGreaterThan(title!.y);
  const first = await page
    .getByText("Woke up early, before the alarm")
    .boundingBox();
  expect(box!.y).toBeLessThan(first!.y);

  const label = await group.getByText("Done today").boundingBox();
  const dated = await group
    .getByTestId(`journal-done:${completedNotes.dated}`)
    .boundingBox();
  const rule = 28;
  expect(dated!.y - label!.y).toBe(rule);
  const firstTime = await page.getByText("8:05", { exact: true }).boundingBox();
  expect(firstTime!.y - (box!.y + box!.height)).toBe(rule);
});

function tickedNote(completed: string): string {
  return `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ncompleted: ${completed}\n---\n`;
}

test("done rows in the group sit on adjacent rules, and each opens its own task", async ({
  page,
}) => {
  await openJournal(page);
  await putNote(page, "Dock/Mail the card.md", tickedNote("2026-10-26"));
  await putNote(page, "Dock/Pay the rates.md", tickedNote("2026-10-26"));
  await returnToTab(page);
  const names = [completedNotes.dated, "Mail the card", "Pay the rates"];
  const ids = names.map((name) => `journal-done:${name}`);
  await expect(page.getByTestId(ids[2])).toBeVisible();

  const boxes = [];
  for (const id of ids) {
    boxes.push((await page.getByTestId(id).boundingBox())!);
  }
  const rule = 28;
  expect(boxes[1].y - boxes[0].y).toBe(rule);
  expect(boxes[2].y - boxes[1].y).toBe(rule);

  const middle = boxes[1];
  await page.mouse.click(middle.x + 40, middle.y + 1);
  await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Task name", exact: true }),
  ).toHaveValue("Mail the card");
});

test("a line under a tick leaves one blank rule", async ({ page }) => {
  await openJournal(page);
  await putNote(
    page,
    "Dock/Post the parcel.md",
    tickedNote("2026-10-26T21:30"),
  );
  await returnToTab(page);
  const tick = page.getByTestId("journal-done:Post the parcel");
  await expect(tick).toBeVisible();
  const last = (await tick.boundingBox())!;
  const rule = 28;
  const blank = await page
    .getByRole("button", { name: "Tap to write" })
    .boundingBox();
  expect(blank!.y - (last.y + last.height)).toBe(rule);

  const field = await tapPage(page);
  const open = (await field.boundingBox())!;
  expect(open.y - (last.y + last.height)).toBe(rule);
});

const quickTimes = ["20:30", "20:35", "20:41", "20:50", "20:58", "21:04", "21:12", "21:20"];
const quickName = (index: number) => `Focus step ${index + 1}`;
const quickRow = (page: Page, index: number) =>
  page.getByTestId(`journal-done:${quickName(index)}`);

async function tickQuickly(page: Page, completed: string[], from = 0) {
  for (const [index, time] of completed.entries()) {
    await putNote(page, `Dock/${quickName(from + index)}.md`, tickedNote(time));
  }
  await returnToTab(page);
}

const today = (times: string[]) => times.map((time) => `2026-10-26T${time}`);

const foldButton = (page: Page, name: string | RegExp) => page.getByRole("button", { name });

async function visitAgain(page: Page) {
  await page.getByRole("tab", { name: "Lists", exact: true }).click();
  await expect(page.getByTestId("journal-screen")).toBeHidden();
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await expect(page.getByTestId("journal-screen")).toBeVisible();
}

test("8 quick ticks read as one line, and a tap opens and closes them in place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openJournal(page);
  await tickQuickly(page, today(quickTimes));
  const fold = foldButton(page, "20:30, 8 done by 21:20");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(quickRow(page, 0)).toHaveCount(0);
  await expect(page.getByText("8 done by 21:20")).toBeInViewport({ ratio: 1 });

  const before = await topOf(fold);
  const chevron = page.getByTestId("journal-fold:20:30").getByTestId("icon:chevron-down");
  await expect.poll(() => turnOf(chevron)).toBe(-90);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  for (const index of quickTimes.keys()) {
    await expect(quickRow(page, index)).toContainText(quickTimes[index]);
  }
  expect(await topOf(fold)).toBe(before);
  await expect.poll(() => turnOf(chevron)).toBe(0);

  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(quickRow(page, 0)).toHaveCount(0);
});

const targetPlaces = [
  {
    where: "at the page's end",
    note: "8:05\n- Woke up early\n\n19:52\n- Went out\n",
    ticks: today(quickTimes),
    fold: "20:30, 8 done by 21:20",
    text: /^.8 done by 21:20$/,
    lines: { elsewhere: "Woke up early", above: "Went out", below: "Tap to write" },
  },
  {
    where: "in the middle of the page",
    note: "8:05\n- Woke up early\n\n19:52\n- Went out\n\n21:30\n- Stretched\n",
    ticks: today(quickTimes),
    fold: "20:30, 8 done by 21:20",
    text: /^.8 done by 21:20$/,
    lines: { elsewhere: "Woke up early", above: "Went out", below: "Stretched" },
  },
  {
    where: "on Done today",
    note: "8:05\n- Woke up early\n\n19:52\n- Went out\n",
    ticks: ["2026-10-26", "2026-10-26", "2026-10-26"],
    fold: "Done today 4 tasks",
    text: /^Done today/,
    lines: { elsewhere: "Went out", below: "Woke up early" },
  },
  {
    where: "on Done today with nothing under it",
    note: "",
    ticks: ["2026-10-26", "2026-10-26", "2026-10-26"],
    fold: "Done today 4 tasks",
    text: /^Done today/,
    lines: { below: "Tap to write" },
  },
];

for (const { where, note, ticks, fold: name, text: words, lines } of targetPlaces) {
  test(`a folded line takes a tap on all its 44 px in every state ${where}`, async ({ page }) => {
    await openJournal(page);
    await putNote(page, `Tasks/${completedNotes.timed}.md`, tickedNote("2026-10-25T18:08"));
    await tickQuickly(page, ticks);
    await expect(page.getByTestId(`journal-done:${completedNotes.timed}`)).toHaveCount(0);
    await visitAgain(page);
    const fold = foldButton(page, name);
    const text = page.getByText(words);
    const field = page.getByLabel("journal line");
    const states = [
      { line: "no", opens: null, is: "open" },
      ...Object.entries(lines).flatMap(([line, opens]) =>
        ["just opened", "typed in", "saving"].map((is) => ({ line, opens, is })),
      ),
    ];
    const seen: Record<string, string> = {};
    for (const { line, opens, is } of states) {
      await putNote(page, journalPath, note);
      await returnToTab(page);
      await expect(page.getByText("typed")).toHaveCount(0);
      await expect(page.getByTestId(/^journal-entry:/)).toHaveCount(note.split("- ").length - 1);
      await expect(fold).toHaveAttribute("aria-expanded", "false");
      if (opens != null) {
        await page.getByText(opens).click();
        await expect(field).toBeFocused();
      }
      if (is === "typed in" || is === "saving") {
        await field.pressSequentially(" typed");
      }
      if (is === "saving") {
        await slowVault(page, 1000);
        await pauseClock(page);
        await page.getByText("October 2026").click();
        await expect(field).toBeVisible();
      }
      const hit = [await targetPx(fold)];
      const taps: string[] = [];
      for (const turned of ["true", "false"]) {
        const box = (await text.boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height + 14, { delay: 50 });
        taps.push((await fold.getAttribute("aria-expanded")) === turned ? "turns" : "misses");
        hit.push(await targetPx(fold));
      }
      seen[`${line} line ${is}`] = `${hit.join(", ")} px, ${taps.join(", ")}`;
      await page.clock.resume();
      await slowVault(page, 0);
      await page.getByText("October 2026").click();
      await expect(field).toHaveCount(0);
      if ((await fold.getAttribute("aria-expanded")) === "true") {
        await fold.click();
      }
    }
    const all = states.map(({ line, is }) => [`${line} line ${is}`, "44, 44, 44 px, turns, turns"]);
    expect(seen).toEqual(Object.fromEntries(all));
  });
}

test("a fold tapped while a line still saves stays where it is, and the line lands once", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openJournal(page);
  const morning = Array.from({ length: 14 }, (_, index) => `- Early line ${index + 1}`);
  await putNote(page, journalPath, `7:05\n${morning.join("\n")}\n`);
  await tickQuickly(
    page,
    today(["08:10", "08:14", "08:19", "08:25", "08:31", "08:36", "08:42", "08:50"]),
  );
  const fold = foldButton(page, "08:10, 8 done by 08:50");
  await expect(fold).toBeVisible();
  const field = await tapPage(page);
  await field.pressSequentially("Deep work, done");
  await expect(fold).toBeInViewport({ ratio: 1 });
  const before = await restingTopOf(fold);

  await slowVault(page, 1000);
  await pauseClock(page);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(quickRow(page, 7)).toBeAttached();
  await expect(field).toBeVisible();
  expect(await topOf(fold)).toBe(before);

  await slowVault(page, 0);
  await page.clock.resume();
  await expect(field).toHaveCount(0);
  await expectNote(page, "- Deep work, done");
  expect(await restingTopOf(fold)).toBe(before);
  const note = (await noteText(page, journalPath))!;
  expect(note.match(/Deep work, done/g)).toHaveLength(1);
});

test("a press on a fold under an open line turns it, and the focus stays on it", async ({
  page,
}) => {
  await openJournal(page);
  await tickQuickly(page, today(quickTimes));
  const fold = foldButton(page, "20:30, 8 done by 21:20");
  await expect(fold).toBeVisible();
  await page.getByText("Went out for dessert with others").click();
  const field = page.getByLabel("journal line");
  await expect(field).toBeFocused();
  await field.press("End");
  await field.pressSequentially(" again");

  await fold.click({ delay: 100 });
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(field).toHaveCount(0);
  await expect(fold).toBeFocused();
  await expectNote(page, "Went out for dessert with others again");
});

test("a folded run at the page's end holds still when you edit the block above and tap the run", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openJournal(page);
  await tickQuickly(page, today(quickTimes));
  const fold = foldButton(page, "20:30, 8 done by 21:20");
  await expect(fold).toBeVisible();
  await scrollToEnd(fold);
  const before = await restingTopOf(fold);
  await page.getByText("Went out for dessert with others").click();
  const field = page.getByLabel("journal line");
  await expect(field).toBeFocused();
  expect(await restingTopOf(fold)).toBe(before);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(field).toHaveCount(0);
  expect(await restingTopOf(fold)).toBe(before);
});

test("3 quick ticks hold still and keep the focus when a fourth syncs in, and fold on the next visit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 1200 });
  await openJournal(page);
  await tickQuickly(page, today(["20:30", "20:35", "20:40"]));
  const middle = quickRow(page, 1);
  await expect(middle).toBeVisible();
  await middle.focus();
  const before = await restingTopOf(middle);

  await tickQuickly(page, today(["21:10"]), 3);
  await expect(quickRow(page, 3)).toBeVisible();
  for (const index of [0, 1, 2]) {
    await expect(quickRow(page, index)).toBeVisible();
  }
  expect(await restingTopOf(middle)).toBe(before);
  await expect(middle).toBeFocused();

  await visitAgain(page);
  await expect(foldButton(page, "20:30, 4 done by 21:10")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(quickRow(page, 0)).toHaveCount(0);

  await tickQuickly(page, today(["21:15"]), 4);
  await expect(foldButton(page, "20:30, 5 done by 21:15")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("quick ticks more than 30 minutes apart stay as they are", async ({ page }) => {
  await openJournal(page);
  await tickQuickly(page, today(["20:30", "20:35", "20:40", "21:11"]));
  for (const index of [0, 1, 2, 3]) {
    await expect(quickRow(page, index)).toBeVisible();
  }
});

test("an open run holds still through an untick and a new tick, and folds after a visit elsewhere", async ({
  page,
}) => {
  await openJournal(page);
  await tickQuickly(page, today(quickTimes.slice(0, 4)));
  await foldButton(page, "20:30, 4 done by 20:50").click();
  const top = await topOf(quickRow(page, 0));

  await quickRow(page, 1).click();
  const editor = page.getByRole("dialog", { name: "Task" });
  await editor.getByRole("button", { name: "mark not done" }).click();
  await expect(editor).toHaveCount(0);
  await expect(quickRow(page, 1)).toHaveCount(0);
  await expect(foldButton(page, "20:30, 3 done by 20:50")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(await topOf(quickRow(page, 0))).toBe(top);

  await tickQuickly(page, today(["21:04", "21:12"]), 4);
  await expect(quickRow(page, 5)).toBeVisible();
  await expect(foldButton(page, "20:30, 5 done by 21:12")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  expect(await topOf(quickRow(page, 0))).toBe(top);

  await visitAgain(page);
  await expect(foldButton(page, "20:30, 5 done by 21:12")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("a line opens above and below a folded run, and the run stays folded", async ({ page }) => {
  await openJournal(page);
  await tickQuickly(page, today(quickTimes));
  const fold = foldButton(page, "20:30, 8 done by 21:20");
  const text = page.getByText("8 done by 21:20");
  await expect(fold).toBeVisible();

  const above = "Went out for dessert with others";
  await page.getByText(above).click();
  const field = page.getByLabel("journal line");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(new RegExp(above));
  await field.press("End");
  await field.pressSequentially(" again");
  await leave(page);
  await expectNote(page, `${above} again`);
  await expect(fold).toHaveAttribute("aria-expanded", "false");

  await tapPage(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  const line = (await text.boundingBox())!;
  const rule = 28;
  expect(await topOf(field)).toBe(line.y + line.height + rule);
  await field.pressSequentially("Deep work, done");
  expect(await topOf(text)).toBe(line.y);
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await leave(page);
  await expectNote(page, "- Deep work, done");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
});

test("a written line splits quick ticks into two runs", async ({ page }) => {
  await openJournal(page);
  await putNote(page, journalPath, "20:45\n- Stretched\n");
  await tickQuickly(page, today([...quickTimes, "21:25"]));
  await expect(foldButton(page, "20:50, 6 done by 21:25")).toBeVisible();
  for (const index of [0, 1, 2]) {
    await expect(quickRow(page, index)).toBeVisible();
  }
  const written = await topOf(page.getByText("Stretched"));
  expect(await topOf(quickRow(page, 2))).toBeLessThan(written);
  expect(await topOf(page.getByText("6 done by 21:25"))).toBeGreaterThan(written);
});

test("Done today folds at 4, and its rows open under a blank rule", async ({ page }) => {
  await openJournal(page);
  const day = "2026-10-26";
  await tickQuickly(page, [day, day]);
  await expect(quickRow(page, 1)).toBeVisible();
  await tickQuickly(page, [day], 2);
  await expect(quickRow(page, 2)).toBeVisible();
  await expect(quickRow(page, 1)).toBeVisible();
  await visitAgain(page);
  const fold = foldButton(page, "Done today 4 tasks");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(quickRow(page, 1)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Done today 4 tasks", exact: true }),
  ).toBeVisible();
  const group = page.getByTestId("journal-done-today");
  await fold.click();
  const rows = group.getByTestId(/^journal-done:/);
  await expect(rows).toHaveCount(4);
  const button = (await fold.boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(await topOf(rows.first()));
});

for (const scale of [1, 2]) {
  test(`a folded run fits 320 px with text at ${scale * 100}%`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openJournal(page);
    await tickQuickly(page, today(quickTimes));
    const fold = page.getByTestId("journal-fold:20:30");
    await expect(fold).toBeVisible();
    await fold.evaluate((line, by) => {
      for (const text of line.querySelectorAll<HTMLElement>("[dir=auto]")) {
        const { fontSize, lineHeight } = getComputedStyle(text);
        text.style.fontSize = `${parseFloat(fontSize) * by}px`;
        text.style.lineHeight = `${parseFloat(lineHeight) * by}px`;
      }
    }, scale);
    const box = async (locator: Locator) => (await locator.boundingBox())!;
    const words = await box(fold.getByText("8 done by 21:20"));
    const chevron = await box(fold.getByTestId("icon:chevron-down"));
    const check = await box(fold.getByTestId("icon:check"));
    expect(check.x + check.width).toBeLessThanOrEqual(words.x);
    expect(words.x + words.width).toBeLessThanOrEqual(chevron.x);
    expect(chevron.x + chevron.width).toBeLessThanOrEqual(320);
    const time = await fold.getByText("20:30").evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { left, right } = range.getBoundingClientRect();
      return { left, right };
    });
    expect(time.left).toBeGreaterThanOrEqual(0);
    expect(time.right).toBeLessThanOrEqual(check.x);
  });
}

async function turnOf(icon: Locator): Promise<number> {
  return icon.evaluate((glyph) => {
    const { a, b } = new DOMMatrix(getComputedStyle(glyph.parentElement!).transform);
    return Math.round((Math.atan2(b, a) * 180) / Math.PI);
  });
}

async function targetPx(button: Locator): Promise<number> {
  return button.evaluate((target) => {
    const { left, top, width, height } = target.getBoundingClientRect();
    const rows = Array.from({ length: Math.round(height) }, (_, row) => top + row + 0.5);
    const at = (y: number) => document.elementFromPoint(left + width / 2, y);
    return rows.filter((y) => target.contains(at(y))).length;
  });
}

async function scrollToEnd(locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    for (let box: Element | null = element; box != null; box = box.parentElement) {
      box.scrollTop = box.scrollHeight;
    }
  });
}

async function restingTopOf(locator: Locator): Promise<number> {
  return locator.evaluate(async (element) => {
    const top = () => element.getBoundingClientRect().top;
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    let last = top();
    for (let still = 0; still < 10; ) {
      await frame();
      still = top() === last ? still + 1 : 0;
      last = top();
    }
    return last;
  });
}

/** A box's top edge, in px. */
async function topOf(locator: Locator): Promise<number> {
  return (await locator.boundingBox())!.y;
}

/**
 * Type, press Return twice, and read the open line and the rows around
 * it after every step. The rule is that nothing above an open line
 * moves, so each read must equal the first. The keys come at the speed
 * of a thumb.
 */
async function expectHeldThroughReturns(
  page: Page,
  field: Locator,
  rows: Locator[],
) {
  // The page follows its end as it grows, which scrolls every row by
  // the same amount. Positions read from the day's heading are the
  // layout alone. Every box is read in one frame, because a scroll
  // between two reads would read as a move that never happened.
  const heading = page.getByRole("heading", { name: "Monday 26" });
  const marks = async () => {
    const handles = await Promise.all(
      [field, heading, ...rows].map((locator) => locator.elementHandle()),
    );
    return page.evaluate((elements: (Element | null)[]) => {
      const [line, title, ...around] = elements;
      const top = (element: Element | null) =>
        element!.getBoundingClientRect().top;
      const origin = top(title);
      return [line, ...around].map((element) => top(element) - origin);
    }, handles);
  };
  const opened = await marks();
  await field.pressSequentially("Read", { delay: 100 });
  expect(await marks()).toEqual(opened);
  await field.press("Enter");
  await expectNote(page, "- Read");
  expect(await marks()).toEqual(opened);
  await field.pressSequentially("Cook", { delay: 100 });
  expect(await marks()).toEqual(opened);
  await field.press("Enter");
  await expectNote(page, "- Cook");
  expect(await marks()).toEqual(opened);
}

test("an open line holds still through its Returns, and the ticks settle after", async ({
  page,
}) => {
  await openJournal(page);
  const tick = page.getByTestId(`journal-done:${completedNotes.timed}`);
  const field = await tapPage(page);
  await expectHeldThroughReturns(page, field, [
    tick,
    page.getByText("16:20", { exact: true }),
    page.getByText("19:52", { exact: true }),
  ]);

  await leave(page);
  // The line wrote a 09:00 block at the end of the note. Once no field
  // is open the tick follows it, as the note's order says.
  expect(await topOf(tick)).toBeGreaterThan(
    await topOf(page.getByText("Cook", { exact: true })),
  );
});

test("an open line holds still when a tick ends the page", async ({ page }) => {
  await openJournal(page);
  await putNote(
    page,
    "Dock/Post the parcel.md",
    tickedNote("2026-10-26T21:30"),
  );
  await returnToTab(page);
  const tick = page.getByTestId("journal-done:Post the parcel");
  await expect(tick).toBeVisible();
  const field = await tapPage(page);
  const rule = 28;
  const end = (await tick.boundingBox())!;
  expect(await topOf(field)).toBe(end.y + end.height + rule);
  await expectHeldThroughReturns(page, field, [
    tick,
    page.getByTestId(`journal-done:${completedNotes.timed}`),
  ]);
});

test("an open line holds still with no ticks at all", async ({ page }) => {
  await page.goto("/journal?vault=");
  await expect(page.getByTestId("journal-screen")).toBeVisible();
  await putNote(
    page,
    journalPath,
    "8:05\n- Woke up early\n\n12:40\n- Ate oatmeal\n",
  );
  await returnToTab(page);
  await expect(page.getByText("Ate oatmeal")).toBeVisible();
  const field = await tapPage(page);
  await expectHeldThroughReturns(page, field, [
    page.getByText("8:05", { exact: true }),
    page.getByText("12:40", { exact: true }),
  ]);
});

test("a Journal opened before the task read holds still as the log lands", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/journal?latency=500");
  await expect(page.getByTestId("journal-screen")).toBeVisible();

  const title = await page
    .getByRole("heading", { name: "Monday 26" })
    .elementHandle();
  await page.evaluate((element) => {
    const rows: { top: number; done: number }[] = [];
    (window as unknown as { __journalTops: typeof rows }).__journalTops = rows;
    const tick = () => {
      rows.push({
        top: Math.round(element!.getBoundingClientRect().top),
        done: document.querySelectorAll('[data-testid^="journal-done:"]').length,
      });
      if (rows.length < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, title);

  await expect(
    page.getByTestId(`journal-done:${completedNotes.timed}`),
  ).toBeVisible();
  const holdMs = 1000;
  await page.waitForTimeout(holdMs);

  const rows = await page.evaluate(
    () =>
      (window as unknown as { __journalTops: { top: number; done: number }[] })
        .__journalTops,
  );
  expect(rows[0].done).toBe(0);
  expect(rows[rows.length - 1].done).toBeGreaterThan(0);

  const first = rows[0].top;
  const last = rows[rows.length - 1].top;
  expect(last).toBeLessThan(first);
  const between = rows
    .map((row) => row.top)
    .filter((top) => Math.abs(top - first) > 2 && Math.abs(top - last) > 2);
  expect(between).toEqual([]);
});

test("a tap on a tick opens the task editor, and an untick removes it", async ({
  page,
}) => {
  await openJournal(page);
  const before = await noteText(page, journalPath);
  const tick = page.getByTestId(`journal-done:${completedNotes.timed}`);
  await tick.click();

  const editor = page.getByRole("dialog", { name: "Task" });
  await expect(editor).toBeVisible();
  // A tick takes no edit on the page: no journal line opens.
  await expect(page.getByLabel("journal line")).toHaveCount(0);

  await editor.getByRole("button", { name: "mark not done" }).click();
  // The toggle closes the sheet, and the row leaves the log.
  await expect(editor).toHaveCount(0);
  await expect(tick).toHaveCount(0);

  // The row left the page, and the daily note never held it.
  expect(await noteText(page, journalPath)).toBe(before);
});

test("a tap, a line and Return write one block above the embed", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;
  const head = before.slice(0, before.indexOf("\n![[daily.base]]"));

  const field = await tapPage(page);
  // The rail ticks until the first keystroke fixes it.
  await expect(page.getByText("09:00")).toBeVisible();
  await field.pressSequentially("Read two chapters");
  await field.press("Enter");
  await field.pressSequentially("Made soup");
  await leave(page);

  const after = (await noteText(page, journalPath)) as string;
  expect(after).toBe(
    `${head}\n09:00\n- Read two chapters\n- Made soup\n\n![[daily.base]]\n`,
  );
  await expect(page.getByText("Read two chapters")).toBeVisible();
  await expect(page.getByText("Made soup")).toBeVisible();
});

test("the page is the composer: no sheet, no Food chip, no bar clock", async ({
  page,
}) => {
  await openJournal(page);
  const bar = page.getByTestId("journal-screen").getByTestId("bottom-bar");
  const rest = await bar.boundingBox();
  // The hint starts in the text column, as the bullets do, so it never
  // crosses the margin's hairline.
  const hint = await page.getByText("Tap to write").boundingBox();
  const text = await page
    .getByText("Woke up early, before the alarm")
    .boundingBox();
  expect(Math.abs(hint!.x - text!.x)).toBeLessThan(1);

  // The bar's Add starts the page's own line, not a sheet.
  await page.getByRole("button", { name: "add entry" }).click();
  const field = page.getByLabel("journal line");
  await expect(field).toBeVisible();
  await field.pressSequentially("typed");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "food entry: off" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "send entry" })).toHaveCount(0);
  await expect(page.getByPlaceholder("What happened?")).toHaveCount(0);
  // No sheet clock: the bar stays where it rests.
  const writing = await bar.boundingBox();
  expect(Math.abs(writing!.y - rest!.y)).toBeLessThan(1);
  await expect(bar).toBeVisible();
  await leave(page);
});

test("a tap with no typing writes nothing", async ({ page }) => {
  await openJournal(page);
  const before = await noteText(page, journalPath);

  await tapPage(page);
  await leave(page);

  expect(await noteText(page, journalPath)).toBe(before);
});

test("the header is read but takes no focus, and a tap there leaves the line", async ({
  page,
}) => {
  // Ticket 20261207-journal-header-focus-ring: the header is no control,
  // so a tab walk from the top passes it on the way into the page. On the
  // web the field's blur also closes the line, so only Android proves the
  // header's own tap (android-journal-header-focus.sh).
  await openJournal(page);
  const header = page.getByTestId("journal-header");
  await expect(
    header.getByRole("group", { name: "food today, 2 entries" }),
  ).toBeVisible();
  await expect(header).not.toHaveAttribute("tabindex");
  await expect(header.locator("[tabindex]")).toHaveCount(0);
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });

  const write = page.getByRole("button", { name: "Tap to write" });
  const stops: boolean[] = [];
  for (let step = 0; step < 80; step++) {
    await page.keyboard.press("Tab");
    stops.push(
      await header.evaluate((box) => {
        const focused = document.activeElement;
        return focused != null && (box.contains(focused) || focused.contains(box));
      }),
    );
    if (await write.evaluate((element) => element === document.activeElement)) {
      break;
    }
  }
  expect(stops).not.toContain(true);
  await expect(write).toBeFocused();

  await tapPage(page);
  await leave(page);
});

test("@oat lists the reference, and a pick writes it with #food", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;

  await page.getByRole("button", { name: "add entry" }).click();
  const field = page.getByLabel("journal line");
  await expect(field).toHaveValue("@");
  // Add opens the bare list, so the operator sees the folder at once.
  await expect(
    page.getByRole("button", { name: "insert reference oatmeal" }),
  ).toBeVisible();

  await field.pressSequentially("oat");
  await expect(
    page.getByRole("button", { name: "insert reference oatmeal" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "insert reference chinese-steamed-eggs" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "insert reference oatmeal" }).click();
  await expect(field).toHaveValue("[[oatmeal]]");
  await expect(field).toBeFocused();
  await field.pressSequentially(" with milk");
  await field.press("Enter");
  await leave(page);

  const after = (await noteText(page, journalPath)) as string;
  expect(after).toContain("- [[oatmeal]] with milk #food");
  expect(changedLines(before, after).length).toBeGreaterThan(0);
});

test("a bare @ lists the references in name order", async ({ page }) => {
  await openJournal(page);
  await page.getByRole("button", { name: "add entry" }).click();
  const rows = page.getByTestId(/^journal-reference:/);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("chinese-steamed-eggs");
  await expect(rows.nth(1)).toContainText("oatmeal");
  await leave(page);
});

test("a line with no food link saves with no tag", async ({ page }) => {
  await openJournal(page);
  const field = await tapPage(page);
  await field.pressSequentially("Walked to the river");
  await field.press("Enter");
  await leave(page);

  const after = (await noteText(page, journalPath)) as string;
  const line = after
    .split("\n")
    .find((text) => text.includes("Walked to the river"));
  expect(line).toBe("- Walked to the river");
  expect(line).not.toContain("#food");
});

test("Add with nothing typed writes nothing", async ({ page }) => {
  await openJournal(page);
  const before = await noteText(page, journalPath);

  await page.getByRole("button", { name: "add entry" }).click();
  const field = page.getByLabel("journal line");
  await expect(field).toHaveValue("@");
  await expect(
    page.getByRole("button", { name: "insert reference oatmeal" }),
  ).toBeVisible();
  await leave(page);

  expect(await noteText(page, journalPath)).toBe(before);
});

test("a tap on an old line edits it where it sits", async ({ page }) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;

  await page.getByText("Plan the weekend hike").click();
  const field = page.getByLabel("journal line");
  await expect(field).toHaveValue(
    "Went out for dessert with others\nPlan the weekend hike",
  );
  await field.press("End");
  await field.pressSequentially(" today");
  await leave(page);

  await expectNote(page, "- Plan the weekend hike today");
  const after = (await noteText(page, journalPath)) as string;
  expect(changedLines(before, after)).toEqual([
    "- Plan the weekend hike today",
  ]);
});

test("Return in the middle of a block adds a bullet there", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;

  await page.getByText("Went out for dessert with others").click();
  const field = page.getByLabel("journal line");
  await field.press("End");
  await field.press("Enter");
  // The line Return made stays, so the next keystroke starts a bullet
  // between the block's two lines.
  await expect(field).toHaveValue(
    "Went out for dessert with others\n\nPlan the weekend hike",
  );
  await field.pressSequentially("Dessert with friends");
  await leave(page);

  await expectNote(page, "- Dessert with friends");
  const after = (await noteText(page, journalPath)) as string;
  expect(after).toBe(
    before.replace(
      "- Went out for dessert with others\n- Plan the weekend hike",
      "- Went out for dessert with others\n- Dessert with friends\n- Plan the weekend hike",
    ),
  );
});

test("a merge keeps the field's text and shows the other app's line", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;
  const outside = before.replace(
    "Plan the weekend hike\n",
    "Plan the weekend hike\n- Wrote this in Obsidian\n",
  );
  // Written under the app, which has not read the note again.
  await putNote(page, journalPath, outside);

  await page.getByText("Plan the weekend hike").click();
  const field = page.getByLabel("journal line");
  await field.press("End");
  await field.pressSequentially(" today");
  // Return saves and leaves the blank line the next bullet goes on. The
  // note moved under the page, so this save stops.
  await field.press("Enter");
  await expect(
    page.getByText(/Your note changed in another app\./),
  ).toBeVisible();
  await expect(field).toHaveValue(
    "Went out for dessert with others\nPlan the weekend hike today\n",
  );

  // The page read the note again, so the next Return lands the merge.
  await field.press("Enter");
  await expect
    .poll(() => noteText(page, journalPath))
    .toContain("Wrote this in Obsidian");

  // The field keeps the session's lines. The other app's line shows as
  // a row, so the operator sees it and the next save leaves it alone.
  // The retry's Return added its blank line; the merge does not touch
  // the field's text.
  await expect(field).toHaveValue(
    "Went out for dessert with others\nPlan the weekend hike today\n\n",
  );
  await expect(page.getByText("Wrote this in Obsidian")).toBeVisible();
  const at = await field.evaluate(
    (el) => (el as HTMLTextAreaElement).selectionStart,
  );
  const end = await field.evaluate(
    (el) => (el as HTMLTextAreaElement).value.length,
  );
  expect(at).toBe(end);
});

test("a tap on another block while a line is open keeps Return saving", async ({
  page,
}) => {
  await openJournal(page);
  await putNote(
    page,
    journalPath,
    "8:05\n- solo\n\n19:52\n- alpha\n- bravo\n- charlie\n\n![[daily.base]]\n",
  );
  await returnToTab(page);
  await expect(page.getByText("bravo", { exact: true })).toBeVisible();

  // Open the three-line block, then the one-line block without closing.
  // The field stays mounted, so it must count Return against the block
  // it now shows, not the one it showed before.
  await page.getByText("bravo", { exact: true }).click();
  const field = page.getByLabel("journal line");
  await expect(field).toHaveValue("alpha\nbravo\ncharlie");
  await page.getByText("solo", { exact: true }).click();
  await expect(field).toHaveValue("solo");

  await field.press("End");
  await field.pressSequentially(" today");
  await field.press("Enter");
  // Return saves the line while the field stays open.
  await expectNote(page, "- solo today");
  await leave(page);
});

test("a pick in the middle of a line keeps the text around it", async ({
  page,
}) => {
  await openJournal(page);
  const field = await tapPage(page);
  await field.pressSequentially("ate @oat today");
  // Move the caret back inside the line, onto the mention, so the list
  // opens mid-line and the pick writes the link where the query sits.
  await field.press("Home");
  for (let step = 0; step < "ate @oat".length; step += 1) {
    await field.press("ArrowRight");
  }
  await expect(
    page.getByRole("button", { name: "insert reference oatmeal" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "insert reference oatmeal" }).click();
  await expect(field).toHaveValue("ate [[oatmeal]] today");
  await field.pressSequentially("!");
  await leave(page);

  await expectNote(page, "- ate [[oatmeal]]! today #food");
});

test("emptying a line deletes it and leaves the block's time", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;

  await page.getByText("Plan the weekend hike").click();
  await page
    .getByLabel("journal line")
    .fill("Went out for dessert with others");
  await leave(page);

  await expect
    .poll(() => noteText(page, journalPath))
    .not.toContain("Plan the weekend hike");
  const after = (await noteText(page, journalPath)) as string;
  expect(after).toBe(before.replace("- Plan the weekend hike\n", ""));
});

test("emptying a block deletes its time too", async ({ page }) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;

  await page.getByText("Plan the weekend hike").click();
  await page.getByLabel("journal line").fill("");
  await leave(page);

  const after = (await noteText(page, journalPath)) as string;
  expect(after).toBe(
    before.replace(
      "19:52\n- Went out for dessert with others\n- Plan the weekend hike\n\n",
      "",
    ),
  );
});

test("the first line creates the note on an empty vault", async ({ page }) => {
  await page.goto("/journal?vault=");
  await expect(page.getByTestId("journal-screen")).toBeVisible();
  await expect(page.getByText("Tap to write")).toBeVisible();
  await expect(page.getByText("Nothing written yet today.")).toHaveCount(0);
  await expect(page.getByLabel("food today, no entries")).toBeVisible();
  await expect(page.getByTestId("food-stat")).toContainText("0");

  const field = await tapPage(page);
  await field.pressSequentially("the first entry");
  await leave(page);
  await expectNote(page, "the first entry");

  const text = await noteText(page, journalPath);
  expect(text).toMatch(/^\d{2}:\d{2}\n- the first entry\n$/);
});

test("a failed write keeps the text and Retry lands it", async ({ page }) => {
  await openJournal(page);
  await failNextWrite(page, "2026-10-26.md");

  const field = await tapPage(page);
  await field.pressSequentially("kept for retry");
  await field.press("Enter");
  await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();
  await expect(page.getByLabel("journal line")).toHaveValue("kept for retry\n");

  await page.getByRole("button", { name: "retry the line" }).click();
  await expectNote(page, "- kept for retry");
  await expect
    .poll(
      async () =>
        (await noteText(page, journalPath))?.match(/- kept for retry/g)?.length,
    )
    .toBe(1);
});

async function openJournalAt(page: Page, hour: number, minute: number) {
  await openJournal(page);
  await page.clock.fastForward(
    await page.evaluate(
      ([toHour, toMinute]) => new Date().setHours(toHour, toMinute, 0, 0) - Date.now(),
      [hour, minute],
    ),
  );
}

const nextJournalPath = "Journal/Daily/2026-10-27.md";

test("a line that failed before midnight waits beside the new day and keeps its own", async ({
  page,
}) => {
  await openJournalAt(page, 23, 58);
  const field = await tapPage(page);
  await field.pressSequentially("late");
  await failNextWrite(page, "2026-10-26.md");
  await page.getByText("October 2026").click();
  await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();
  await expect(field).toHaveValue("late");

  await failNextWrite(page, "2026-10-26.md");
  await page.clock.fastForward("03:00");
  await expect(page.getByText("Tuesday 27")).toBeVisible();
  await expect(page.getByLabel("journal line")).toHaveCount(0);
  await expect(page.getByText(/Couldn't save the line for Monday 26\./)).toBeVisible();

  await page.getByRole("button", { name: "retry the line" }).click();
  await expectNote(page, "23:58\n- late");
  expect(await noteText(page, nextJournalPath)).toBeNull();

  const today = await tapPage(page);
  await today.pressSequentially("early");
  await leave(page);
  await expect
    .poll(() => noteText(page, nextJournalPath))
    .toMatch(/^00:0\d\n- early\n$/);
});

test("a line typed over midnight stays on its page until Add starts the new day", async ({
  page,
}) => {
  await openJournalAt(page, 23, 58);
  const field = await tapPage(page);
  await field.pressSequentially("late");
  await page.clock.fastForward("03:00");
  await expect(page.getByText("Monday 26")).toBeVisible();
  await field.pressSequentially(" and later");
  await expect(field).toHaveValue("late and later");

  await page.getByRole("button", { name: "add entry" }).click();
  await expect(page.getByText("Tuesday 27")).toBeVisible();
  const today = page.getByLabel("journal line");
  await expect(today).toHaveValue("@");
  await expect(today).toBeFocused();
  await today.pressSequentially("oat");
  await leave(page);

  await expectNote(page, "23:58\n- late and later");
  await expect
    .poll(() => noteText(page, nextJournalPath))
    .toMatch(/^00:0\d\n- @oat\n$/);
});

test("a retry that landed writes one copy under another line", async ({
  page,
}) => {
  await openJournal(page);
  await failNextWrite(page, "2026-10-26.md");
  const field = await tapPage(page);
  await field.pressSequentially("kept for retry");
  await field.press("Enter");
  await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();

  // The write landed after all, and another line now ends the note.
  const landed = `${(await noteText(page, journalPath)) as string}\n19:52\n- other\n`;
  await putNote(page, journalPath, landed);
  await returnToTab(page);

  await page.getByRole("button", { name: "retry the line" }).click();
  // The press blurs the field, and the close after the retry saves the
  // rest. The session moved onto the block the line landed in, so that
  // close writes nothing new.
  await expect(page.getByLabel("journal line")).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await noteText(page, journalPath))?.match(/- kept for retry/g)?.length,
    )
    .toBe(1);
  expect(await noteText(page, journalPath)).toContain("19:52\n- other");
  await leave(page);
});

test("a note changed in another app stops the write and keeps the text", async ({
  page,
}) => {
  await openJournal(page);
  const before = (await noteText(page, journalPath)) as string;
  const outside = before.replace(
    "Plan the weekend hike\n",
    "Plan the weekend hike\n- Wrote this in Obsidian\n",
  );
  // Written under the app, which has not read the note again.
  await putNote(page, journalPath, outside);

  await page.getByText("Plan the weekend hike").click();
  const field = page.getByLabel("journal line");
  await field.press("End");
  await field.pressSequentially(" today");
  // The page closes, the save stops, and the field stays open with the
  // text, so it is not read as a closed session here.
  await page.getByText("October 2026").click();

  await expect(
    page.getByText(/Your note changed in another app\./),
  ).toBeVisible();
  // Nothing was written, and the text stays on the page for a retry.
  expect(await noteText(page, journalPath)).toBe(outside);
  await expect(page.getByLabel("journal line")).toHaveValue(
    "Went out for dessert with others\nPlan the weekend hike today",
  );

  // The page read the note again, so the retry lands on the new version.
  await page.getByRole("button", { name: "retry the line" }).click();
  await expect
    .poll(() => noteText(page, journalPath))
    .toContain("Plan the weekend hike today");
  const landed = outside.replace(
    "- Plan the weekend hike\n",
    "- Plan the weekend hike today\n",
  );
  expect(await noteText(page, journalPath)).toBe(landed);

  // The field keeps the session's text, and the other app's line shows
  // as a row, so the save the keyboard down makes next leaves it alone.
  await expect(page.getByLabel("journal line")).toHaveValue(
    "Went out for dessert with others\nPlan the weekend hike today",
  );
  await expect(page.getByText("Wrote this in Obsidian")).toBeVisible();
  // A blur and the tap that caused it both close a session, and the
  // second waits 400 ms. The page's clock is the suite's, so let it run.
  await page.clock.runFor(600);
  await leave(page);
  expect(await noteText(page, journalPath)).toBe(landed);
});

test("a reference link opens its note, and a missing one says so", async ({
  page,
}) => {
  await openJournal(page);
  await page.getByRole("link", { name: "open reference oatmeal" }).click();
  const sheet = page.getByRole("dialog", { name: "Reference: oatmeal" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Rolled oats with milk and brown sugar.");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);

  // The same link opens the same note again.
  await page.getByRole("link", { name: "open reference oatmeal" }).click();
  await expect(sheet).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);

  const before = (await noteText(page, journalPath)) as string;
  await putNote(
    page,
    journalPath,
    before.replace(
      "Plan the weekend hike\n",
      "Plan the weekend hike\n\n21:00\n- Ate: [[no-such-note]] #food\n",
    ),
  );
  await returnToTab(page);
  await page.getByRole("link", { name: "open reference no-such-note" }).click();
  await expect(
    page.getByRole("dialog", { name: "Reference: no-such-note" }),
  ).toContainText("That reference note is missing.");
});

test("a reference link's press area covers its ruled line at 360", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openJournal(page);

  // Inline links sit in running text, so the 44pt floor exempts them
  // (WCAG 2.5.8). The press box still has to cover the whole 28pt rule.
  const link = page.getByRole("link", { name: "open reference oatmeal" });
  const box = await link.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(27.5);

  // The locator waits for the scroll to end and checks the link is under the point.
  await link.click({ position: { x: 2, y: 1 } });
  await expect(
    page.getByRole("dialog", { name: "Reference: oatmeal" }),
  ).toBeVisible();
});

test.describe("axe", () => {
  test("the journal page and its open line", async ({ page }) => {
    await openJournal(page);
    await expect(
      page.getByText("Woke up early, before the alarm"),
    ).toBeVisible();
    await tickQuickly(page, today(quickTimes));
    await expect(foldButton(page, "20:30, 8 done by 21:20")).toBeVisible();
    const pageScan = await new AxeBuilder({ page }).analyze();
    expect(
      pageScan.violations.filter(
        (finding) =>
          finding.impact === "serious" || finding.impact === "critical",
      ),
    ).toEqual([]);

    const field = await tapPage(page);
    await field.pressSequentially("typed");
    const writeScan = await new AxeBuilder({ page }).analyze();
    expect(
      writeScan.violations.filter(
        (finding) =>
          finding.impact === "serious" || finding.impact === "critical",
      ),
    ).toEqual([]);
  });
});

test("a failed line under a dismissed toast saves on the next start, with the Journal unopened", async ({
  page,
}) => {
  await openJournal(page);
  await failNextWrite(page, "2026-10-26.md");
  const field = await tapPage(page);
  await field.pressSequentially("kept over a restart");
  await page.getByText("October 2026").click();
  await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();
  await page.getByRole("button", { name: "dismiss the failure" }).click();
  expect(await noteText(page, journalPath)).not.toContain("kept over a restart");

  await page.goto("/");
  await expectNote(page, "- kept over a restart");
  await expect(page.getByRole("tab", { name: "Lists", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await openJournal(page);
  await expect(page.getByText("Woke up early, before the alarm")).toBeVisible();
  expect(await noteText(page, journalPath)).not.toContain("kept over a restart");
});

const linesPastTheToast = {
  "latin letters": "Buy the long list of things for the trip",
  "emoji": "🎉".repeat(40),
  "wide capitals": "WWWWWW MMMMMM WWWWWW MMMMMM WWWWWW MMMMMM",
  "Japanese": "今日は朝ごはんを食べてから散歩に行きましたそして本を読みました",
};

for (const [letters, line] of Object.entries(linesPastTheToast)) {
  test(`a question about a waiting line of ${letters} shows in full on a narrow phone`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openJournalAt(page, 23, 58);
    await putNote(page, journalPath, "8:00\n- early\n\n9:00\n- milk\n\n12:00\n- noon\n");
    await returnToTab(page);
    await page.getByText("milk", { exact: true }).click();
    const field = page.getByLabel("journal line");
    await failNextWrite(page, "2026-10-26.md");
    await field.fill(line);
    await page.getByText("October 2026").click();
    await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();

    const theirs = "8:00\n- early walk\n\n9:00\n- milk\n\n12:00\n- noon nap\n";
    await putNote(page, journalPath, theirs);
    await page.clock.fastForward("03:00");
    await expect(page.getByText("Tuesday 27")).toBeVisible();
    const today = await tapPage(page);
    await today.pressSequentially("tea");
    await failNextCreate(page, "2026-10-27.md");
    await page.getByText("October 2026").click();

    const question = page.getByRole("alert");
    const lead = question.getByText("Note may have changed. Retry saves", { exact: true });
    const ending = question.getByText("for Monday 26 and 1 more.", { exact: true });
    const quote = question.getByText(`"${line}"`, { exact: true });
    for (const part of [lead, quote, ending]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    const hidden = (part: Locator) =>
      part.evaluate((node) => ({
        right: node.scrollWidth > node.clientWidth,
        below: node.scrollHeight > node.clientHeight,
      }));
    expect(await hidden(lead)).toEqual({ right: false, below: false });
    expect(await hidden(ending)).toEqual({ right: false, below: false });
    expect((await hidden(quote)).right).toBe(true);
    expect(await noteText(page, journalPath)).toBe(theirs);
  });
}

test("keys typed before midnight and never saved land on their day, and a toast names it", async ({
  page,
}) => {
  await openJournalAt(page, 23, 58);
  const field = await tapPage(page);
  await field.pressSequentially("late");
  await page.clock.fastForward("03:00");
  await page.goto("/");
  await expectNote(page, "23:58\n- late");
  expect(await noteText(page, nextJournalPath)).not.toContain("late");

  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await expect(page.getByText("Saved the line you wrote on Monday 26.")).toBeVisible();
  await expect(page.getByRole("button", { name: "retry the line" })).toHaveCount(0);
  await page.getByRole("button", { name: "dismiss the message" }).click();
  await expect(page.getByText("Saved the line you wrote on Monday 26.")).toHaveCount(0);
});

test("a line you leave after its save fails stays on the page and opens again", async ({
  page,
}) => {
  await openJournal(page);
  await failNextWrite(page, "2026-10-26.md");
  const field = await tapPage(page);
  await field.pressSequentially("still here");
  await page.getByText("October 2026").click();
  await expect(page.getByText(/Couldn't save the line\./)).toBeVisible();

  await failNextWrite(page, "2026-10-26.md");
  await page.getByRole("button", { name: "add entry" }).click();
  await expect(page.getByLabel("journal line")).toHaveValue("@");
  await expect(page.getByText("still here")).toBeVisible();
  await page.getByText("still here").click();
  await expect(page.getByLabel("journal line")).toHaveValue("still here");
  await leave(page);
  await expectNote(page, "- still here");
  await expect
    .poll(async () => (await noteText(page, journalPath))?.match(/- still here/g)?.length)
    .toBe(1);
});
