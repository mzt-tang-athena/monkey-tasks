import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import {
  board,
  completedNotes,
  months,
  supplements,
  tabs,
  tomorrow,
  undated,
} from "../data";
import { expectAbove, livePage, openMain, press, row } from "../locators";
import { smallTargets, type SmallTarget } from "../targets";
import { doubleText } from "../text-size";
import { rgb, setTheme } from "../theme";
import { THEMES } from "../../src/theme/palettes";
import {
  failNextCreate,
  failNextWrite,
  noteText,
  putNote,
  returnToTab,
} from "../vault";

/**
 * Ticket 0063: names, states, touch targets, alerts, the non-drag
 * reorder and focus. The axe scan sits at the end.
 */

async function openLists(page: Page) {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
}

async function openPlanner(page: Page, mode: "day" | "week" | "month") {
  await page.goto("/planner");
  await expect(page.getByTestId("day-heading")).toBeVisible();
  if (mode !== "day") {
    const name = mode === "week" ? "Week" : "Month";
    await page.getByRole("tab", { name, exact: true }).click();
  }
  if (mode === "week") {
    await expect(
      page.getByRole("button", { name: tomorrow.short }),
    ).toBeVisible();
  }
  if (mode === "month") {
    await expect(page.getByTestId("month-title")).toBeVisible();
  }
}

async function expectTargets(page: Page) {
  expect(await smallTargets(page)).toEqual([]);
}

/**
 * A done row is one ruled line of the page's text, so the line height
 * bounds its box and WCAG 2.5.8 exempts it, as it exempts the writing
 * line. The exemption holds only while the box is one ruled line tall:
 * `journal.line` in `src/theme/tokens.ts`.
 *
 * The row's `hitSlop` adds reach on the phone, and react-native-web
 * ignores it. So the web reach is the box, and this gate cannot see
 * the slop. `android-journal-done.sh` taps outside the box to prove it.
 */
const journalLine = 28;

const notADoneRow = (target: SmallTarget) =>
  target.testId?.startsWith("journal-done:") !== true;

async function expectJournalTargets(page: Page) {
  const small = await smallTargets(page);
  expect(small.filter(notADoneRow)).toEqual([]);
  const rows = small.filter((target) => !notADoneRow(target));
  expect(rows.length).toBeGreaterThan(0);
  for (const target of rows) {
    expect(target.height).toBe(journalLine);
  }
}

/** The board seed, with the Board switched on through Settings. */
async function openBoard(page: Page) {
  await page.goto(`/?vault=${board.seed}`);
  await expect(page.getByTestId("lists-toolbar")).toBeVisible();
  await press(page, page.getByRole("button", { name: "list menu" }));
  await press(page, page.getByRole("menuitem", { name: "Settings" }));
  await press(page, page.getByRole("switch", { name: "Board" }));
  await page.goBack();
  await press(page, page.getByRole("tab", { name: board.tab, exact: true }));
  await expect(page.getByTestId("board-header:active")).toBeVisible();
  await expect(row(livePage(page), board.active.first)).toBeVisible();
}

/** The Journal tab at 360, on today's note. */
async function openJournal(page: Page) {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await expect(page.getByTestId("journal-screen")).toBeVisible();
  await expect(page.getByText("Woke up early, before the alarm")).toBeVisible();
  await expect(
    page.getByTestId(`journal-done:${completedNotes.timed}`),
  ).toBeVisible();
}

/** Switch palette and wait for the page to repaint in it. */
async function usePalette(page: Page, name: "budget" | "midnight") {
  await setTheme(page, name);
  await expect
    .poll(() =>
      page
        .getByTestId("journal-screen")
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe(rgb(THEMES[name].paper));
}

/** The open writing line on the Journal page. */
async function openWritingLine(page: Page) {
  await press(page, page.getByRole("button", { name: "add entry" }));
  await expect(page.getByLabel("journal line")).toBeVisible();
}

/**
 * The writing line is one ruled line tall. WCAG 2.5.8 exempts a target
 * whose size the line height of the text constrains, and the field
 * spans the page's measure. Every other target keeps the 44 floor.
 */
async function expectWritingLine(page: Page) {
  await openWritingLine(page);
  const box = await page.getByLabel("journal line").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(250);
  expect(
    (await smallTargets(page)).filter(
      (target) => target.role !== "textbox" && notADoneRow(target),
    ),
  ).toEqual([]);
}

test.describe("row names and states", () => {
  test("a row body is named by its task and its meta", async ({ page }) => {
    await openLists(page);

    await expect(
      row(livePage(page), supplements).getByRole("button", {
        name: `${supplements}, 7:00 PM`,
      }),
    ).toBeVisible();
  });

  test("a month cell with tasks says so in its name, and a pick selects it", async ({
    page,
  }) => {
    await openPlanner(page, "month");
    const grid = page.getByRole("grid", { name: months.current });
    const cell = grid.getByRole("gridcell", { name: /Monday 26, \d+ tasks?/ });

    await expect(cell).toHaveAttribute("aria-selected", "false");
    await press(page, cell);
    await expect(cell).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("states", () => {
  test("the selected period strip cell is a selected tab", async ({ page }) => {
    await openPlanner(page, "day");
    const days = page.getByRole("tablist", { name: "days" });

    await expect(
      days.getByRole("tab", { name: "Mon 26" }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      days.getByRole("tab", { name: "Tue 27" }),
    ).toHaveAttribute("aria-selected", "false");
  });

  test("the selected month strip cell is a selected tab", async ({ page }) => {
    await openPlanner(page, "month");
    const monthsRail = page.getByRole("tablist", { name: "months" });

    await expect(
      monthsRail.getByRole("tab", { name: months.currentCell }),
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      monthsRail.getByRole("tab", { name: months.nextCell }),
    ).toHaveAttribute("aria-selected", "false");
  });

  test("the sort button reports its menu's expanded state", async ({ page }) => {
    await openLists(page);
    const sort = page.getByRole("button", { name: "sort list" });

    await expect(sort).toHaveAttribute("aria-expanded", "false");
    await press(page, sort);
    await expect(sort).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("radiogroup", { name: "Sort list" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sort).toHaveAttribute("aria-expanded", "false");
  });

  test("the list menu button reports its menu's expanded state", async ({ page }) => {
    await openLists(page);
    const menu = page.getByRole("button", { name: "list menu" });

    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await press(page, menu);
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  test("the sort options are radios in a radiogroup", async ({ page }) => {
    await openLists(page);
    await press(page, page.getByRole("button", { name: "sort list" }));

    const group = page.getByRole("radiogroup", { name: "Sort list" });
    await expect(
      group.getByRole("radio", {
        name: "My order Drag rows to sort",
        exact: true,
      }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      group.getByRole("radio", { name: "Due date Soonest first", exact: true }),
    ).toHaveAttribute("aria-checked", "false");
  });

  test("each tab group sits in a tablist", async ({ page }) => {
    await openLists(page);
    await expect(page.getByRole("tablist", { name: "Lists" })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "screens" })).toBeVisible();

    await openPlanner(page, "day");
    await expect(page.getByRole("tablist", { name: "planner mode" })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "task form" })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "days" })).toBeVisible();
  });

  test("each editor field is named by its label", async ({ page }) => {
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(
      editor.getByRole("textbox", { name: "Task name", exact: true }),
    ).toBeVisible();

    // Each picker's one field carries its own name.
    await press(page, editor.getByRole("button", { name: /^change list/ }));
    await expect(
      page.getByRole("textbox", { name: "Find a list", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await press(page, editor.getByRole("button", { name: "add repeat" }));
    await press(page, page.getByRole("button", { name: /^Advanced/ }));
    await expect(
      page.getByRole("textbox", { name: "Repeat rule", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await press(page, editor.getByRole("button", { name: /note$/ }));
    await expect(
      page.getByRole("textbox", { name: "Note", exact: true }),
    ).toBeVisible();
  });
});

test.describe("touch targets", () => {
  test("Lists", async ({ page }) => {
    await openLists(page);
    await expectTargets(page);
  });

  test("Inbox Notes", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Inbox Notes", exact: true }).click();
    await expect(page.getByTestId("note-card:202610260830.md")).toBeVisible();
    await expectTargets(page);
  });

  test("the open note composer", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("tab", { name: "Inbox Notes", exact: true }).click();
    await page.getByRole("button", { name: "add note" }).click();
    await expect(page.getByRole("dialog", { name: "New note" })).toHaveCSS(
      "opacity",
      "1",
    );
    await expectTargets(page);
  });

  test("Planner in day mode", async ({ page }) => {
    await openPlanner(page, "day");
    await expectTargets(page);
  });

  test("Planner in week mode", async ({ page }) => {
    await openPlanner(page, "week");
    await expectTargets(page);
  });

  test("Planner in month mode", async ({ page }) => {
    await openPlanner(page, "month");
    await expectTargets(page);
  });

  test("the editor", async ({ page }) => {
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(
      editor.getByRole("textbox", { name: "Task name", exact: true }),
    ).toBeVisible();
    await expect(editor).toHaveCSS("opacity", "1");
    await expectTargets(page);
  });

  test("the open capture sheet", async ({ page }) => {
    await openLists(page);
    await press(page, page.getByRole("button", { name: "add task" }));
    await expect(page.getByRole("dialog", { name: "Add a task" })).toBeVisible();
    // The panel's entrance scales it up to full size. Measure once it
    // has landed.
    const send = page.getByRole("button", { name: "send task" });
    await expect
      .poll(async () => (await send.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(43.9);
    await expectTargets(page);
  });

  for (const palette of ["budget", "midnight"] as const) {
    test(`Journal in ${palette}`, async ({ page }) => {
      await openJournal(page);
      await usePalette(page, palette);
      await expectJournalTargets(page);
    });

    test(`the open writing line in ${palette}`, async ({ page }) => {
      await openJournal(page);
      await usePalette(page, palette);
      await expectWritingLine(page);
    });
  }

  test("Settings", async ({ page }) => {
    await openLists(page);
    await press(page, page.getByRole("button", { name: "list menu" }));
    await press(page, page.getByRole("menuitem", { name: "Settings" }));
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expectTargets(page);
  });

  test("the Board", async ({ page }) => {
    await openBoard(page);
    await expectTargets(page);
  });

  test("the month cell reaches 44 by 44 at 360pt", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openPlanner(page, "month");
    const cell = page.getByRole("gridcell", { name: /Monday 26/ });
    const box = await cell.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(43.5);
    expect(box!.height).toBeGreaterThanOrEqual(43.5);
  });
});

test.describe("errors announce", () => {
  test("a list write error is an alert", async ({ page }) => {
    await openLists(page);
    await failNextWrite(page, `${undated.second}.md`);

    await press(page, row(livePage(page), undated.second).getByRole("checkbox"));

    await expect(
      page.getByRole("alert").filter({ hasText: "not saved" }),
    ).toContainText("not saved");
  });

  test("the repair notice is an alert", async ({ page }) => {
    await openLists(page);
    await putNote(
      page,
      "Tasks/Broken note.md",
      '---\nkind: "[[tasks]]"\n---\n\nNo created date.\n',
    );
    await returnToTab(page);

    // The neighbouring page's peek draws the same alert, so read the
    // live one.
    await expect(
      page
        .getByTestId("pager-live")
        .getByRole("alert")
        .filter({ hasText: "Needs repair" }),
    ).toBeVisible();
  });

  test("the editor save error is an alert", async ({ page }) => {
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    await failNextWrite(page, `${undated.second}.md`);

    // The sheet writes each change, so a picked day is the save.
    await press(page, page.getByRole("button", { name: "add due date" }));
    await press(page, page.getByRole("button", { name: "Tomorrow" }));

    await expect(
      page.getByRole("alert").filter({ hasText: "Not saved" }),
    ).toBeVisible();
  });

  test("the capture failure toast is an alert", async ({ page }) => {
    await openLists(page);
    await failNextCreate(page, "Buy stamps for card.md");
    await press(page, page.getByRole("button", { name: "add task" }));
    await page.getByPlaceholder("Add a task").fill("Buy stamps for card");
    await press(page, page.getByRole("button", { name: "send task" }));

    await expect(
      page.getByRole("alert").filter({ hasText: "create failed" }),
    ).toBeVisible();
  });
});

test.describe("non-drag paths", () => {
  test("the grip is a slider whose steps move the row one place and write the order", async ({
    page,
  }) => {
    await openLists(page);
    await press(page, page.getByRole("button", { name: "sort list" }));
    await press(
      page,
      page.getByRole("radio", { name: "My order Drag rows to sort" }),
    );
    await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));

    const grip = page.getByRole("slider", {
      name: `reorder ${undated.first}`,
    });
    await expect(grip).toHaveAttribute("aria-valuenow", "1");

    // Arrow down is the increment action: one place down the list.
    await grip.focus();
    await expect(grip).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
    await expect
      .poll(() => noteText(page, `Tasks/${undated.first}.md`))
      .toContain("order: 2");
    await expect
      .poll(() => noteText(page, undated.secondPath))
      .toContain("order: 1");
    await expect(grip).toHaveAttribute("aria-valuenow", "2");

    // Arrow up is the decrement action, and it lands the row back.
    await page.keyboard.press("ArrowUp");
    await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));
    await expect
      .poll(() => noteText(page, `Tasks/${undated.first}.md`))
      .toContain("order: 1");
    await expect
      .poll(() => noteText(page, undated.secondPath))
      .toContain("order: 2");
  });

  test("the split grabber is adjustable and its actions move it one hour row", async ({
    page,
  }) => {
    await openPlanner(page, "day");
    const slider = page.getByRole("slider", { name: "resize timeline" });
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute("aria-valuenow", /\d+/);

    const top = page.getByTestId("day-split:top");
    const before = (await top.boundingBox())?.height ?? 0;
    await slider.focus();
    await expect(slider).toBeFocused();
    await page.keyboard.press("ArrowDown");

    await expect.poll(async () => (await top.boundingBox())?.height ?? 0).toBeLessThan(
      before - 30,
    );
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(async () => Math.abs(((await top.boundingBox())?.height ?? 0) - before))
      .toBeLessThan(2);
  });
});

test.describe("overlays", () => {
  test("a menu moves focus into it and back to its button", async ({ page }) => {
    await openLists(page);
    const sort = page.getByRole("button", { name: "sort list" });
    await expect(sort).toHaveAttribute("aria-haspopup", "menu");

    await press(page, sort);
    await expect(page.getByRole("radiogroup", { name: "Sort list" })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("role")),
      )
      .toBe("radio");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("radiogroup", { name: "Sort list" })).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      )
      .toBe("sort list");
  });

  test("the screen behind a menu is inert", async ({ page }) => {
    await openLists(page);
    await expect(page.locator("[inert]")).toHaveCount(0);

    await press(page, page.getByRole("button", { name: "list menu" }));

    await expect(page.getByRole("menu", { name: "List menu" })).toBeVisible();
    await expect(page.locator("[inert]")).toHaveCount(1);
  });

  test("the capture sheet moves focus in and back to Add", async ({ page }) => {
    await openLists(page);
    const add = page.getByRole("button", { name: "add task" });
    await add.focus();
    await press(page, add);

    const dialog = page.getByRole("dialog", { name: "Add a task" });
    await expect(dialog).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          document
            .querySelector('[role="dialog"]')
            ?.contains(document.activeElement) ?? false,
        ),
      )
      .toBe(true);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      )
      .toBe("add task");
  });
});

test.describe("axe", () => {
  async function scan(page: Page, where: string, include?: string) {
    const builder = new AxeBuilder({ page });
    if (include != null) {
      builder.include(include);
    }
    const result = await builder.analyze();
    const bad = result.violations.filter(
      (finding) => finding.impact === "serious" || finding.impact === "critical",
    );
    expect(
      bad.map((finding) => ({
        id: finding.id,
        nodes: finding.nodes.map((node) => node.target.join(" ")),
      })),
      where,
    ).toEqual([]);
  }

  test("Lists", async ({ page }) => {
    await openLists(page);
    await scan(page, "lists");
  });

  test("the Board", async ({ page }) => {
    await openBoard(page);
    await scan(page, "board");
  });

  test("Planner in day mode", async ({ page }) => {
    await openPlanner(page, "day");
    await scan(page, "planner day");
  });

  test("Planner in week mode", async ({ page }) => {
    await openPlanner(page, "week");
    await scan(page, "planner week");
  });

  test("Planner in month mode", async ({ page }) => {
    await openPlanner(page, "month");
    await scan(page, "planner month");
  });

  test("the editor", async ({ page }) => {
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(editor.getByRole("textbox", { name: "Task name" })).toBeVisible();
    await expect(editor).toHaveCSS("opacity", "1");
    await scan(page, "editor", '[role="dialog"]');
  });

  test("every part of the question scrolls into view with doubled text", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(editor).toHaveCSS("opacity", "1");
    const text = (await noteText(page, undated.secondPath)) ?? "";
    await putNote(page, undated.secondPath, text.replace(/^---\n/, "---\ntitle: Call Gran\n"));
    const name = editor.getByRole("textbox", { name: "Task name" });
    await name.fill("Call Dad");
    await name.blur();
    const banner = editor.getByRole("alert");
    await expect(banner).toContainText("Call Gran");
    await doubleText(page);
    await expect(banner.getByText("Theirs: Call Gran")).toBeInViewport({ ratio: 1 });

    for (const part of [
      editor.getByRole("button", { name: "add due date" }),
      banner.getByText("Not saved."),
      banner.getByText("Theirs: Call Gran"),
      banner.getByRole("button", { name: /^keep mine/ }),
      banner.getByRole("button", { name: /^use theirs/ }),
      editor.getByRole("button", { name: "task menu" }),
      name,
    ]) {
      await part.scrollIntoViewIfNeeded();
      await expect(part).toBeInViewport({ ratio: 0.9 });
    }
  });

  for (const { screen, width, height, isLarge } of [
    { screen: "a phone", width: 412, height: 915, isLarge: false },
    { screen: "a small phone with doubled text", width: 320, height: 568, isLarge: true },
  ]) {
    test(`the show control stays above both answers on ${screen}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openLists(page);
      await press(
        page,
        row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
      );
      const editor = page.getByRole("dialog", { name: "Task" });
      await expect(editor).toHaveCSS("opacity", "1");
      const lines = (first: string, second: string, third: string) =>
        [
          `${first} the blue folder and the spare keys, then park behind the hall near the gate.`,
          `Ask ${second} about the ramp, the lift and the chairs for the back of the room.`,
          `The door code is ${third}, and the desk closes at noon, so ring before you set off.`,
        ].join("\n\n");
      const text = (await noteText(page, undated.secondPath)) ?? "";
      await putNote(page, undated.secondPath, `${text}\n${lines("Fetch", "Kim", "4411")}\n`);
      await press(page, editor.getByRole("button", { name: /note$/ }));
      await page.getByRole("textbox", { name: "Note", exact: true }).fill(lines("Take", "Ann", "1111"));
      await press(page, page.getByRole("button", { name: "done with the note" }));
      const banner = editor.getByRole("alert");
      await expect(banner).toContainText("Not saved.");
      if (isLarge) {
        await doubleText(page);
      }

      const answersBelow = async (show: RegExp) => {
        await expect(banner.getByRole("button")).toHaveText([show, "Keep mine", "Use theirs"]);
        const [control, mine, theirs] = await banner
          .getByRole("button")
          .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
        const box = await banner.evaluate((alert) => alert.getBoundingClientRect().toJSON());
        expect(control.right).toBeLessThanOrEqual(box.right);
        expect(Math.min(mine.top, theirs.top)).toBeGreaterThanOrEqual(control.bottom);
        expect(isLarge || mine.top === theirs.top).toBe(true);
        return [mine, theirs].map(({ left, top }) => [left, Math.round(top - control.bottom)]);
      };
      const closed = await answersBelow(/^Show \d+ more/);
      await press(page, banner.getByRole("button", { name: /^Show \d+ more/ }));
      await expect(banner).toContainText("4411");
      expect(await answersBelow(/^Show less/)).toEqual(closed);
    });
  }

  for (const palette of ["budget", "midnight"] as const) {
    test(`the question after a clash fits a small phone in ${palette}`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await openLists(page);
      await setTheme(page, palette);
      await press(
        page,
        row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
      );
      const editor = page.getByRole("dialog", { name: "Task" });
      await expect(editor).toHaveCSS("opacity", "1");
      const theirs = `Call Mum about ${"the summer trip and ".repeat(16)}the tickets`;
      const text = (await noteText(page, undated.secondPath)) ?? "";
      await putNote(page, undated.secondPath, text.replace(/^---\n/, `---\ntitle: ${theirs}\n`));
      const name = editor.getByRole("textbox", { name: "Task name" });
      await name.fill(`${theirs} home`);
      await name.blur();

      const banner = editor.getByRole("alert");
      await expect(banner).toContainText("the tickets home");
      const answers = async () => {
        for (const answer of [/^keep mine/, /^use theirs/]) {
          await expect(banner.getByRole("button", { name: answer })).toBeInViewport({ ratio: 1 });
        }
      };
      await answers();
      await press(page, banner.getByRole("button", { name: "Show the full text" }));
      await expect(banner).toContainText(`Theirs: ${theirs}`);
      await answers();
      await expect(editor.getByRole("button", { name: "task menu" })).toBeInViewport({ ratio: 1 });
      await expectTargets(page);
      await scan(page, `clash ${palette}`, '[role="dialog"]');
    });
  }

  test("the open capture sheet", async ({ page }) => {
    await openLists(page);
    await press(page, page.getByRole("button", { name: "add task" }));
    await expect(page.getByRole("dialog", { name: "Add a task" })).toHaveCSS("opacity", "1");
    await scan(page, "capture sheet");
  });

  test("the reference picker and its preview", async ({ page }) => {
    await openLists(page);
    await press(
      page,
      row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
    );
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(editor.getByRole("textbox", { name: "Task name" })).toBeVisible();

    await press(page, editor.getByRole("button", { name: "link a reference" }));
    const picker = page.getByRole("dialog", { name: "Reference" });
    await expect(picker).toHaveCSS("opacity", "1");
    await expectTargets(page);
    await scan(page, "reference picker");

    await page.getByRole("textbox", { name: "Find a reference" }).fill("oats");
    await press(
      page,
      picker.getByRole("button", { name: "oatmeal, physical, recipes" }),
    );
    await press(page, page.getByRole("button", { name: "Done", exact: true }));
    await expect(page.getByRole("dialog", { name: "Reference" })).toHaveCount(0);

    await press(
      page,
      editor.getByRole("button", { name: "open reference oatmeal" }),
    );
    const preview = page.getByRole("dialog", { name: "Reference" });
    await expect(preview.getByText(/Rolled oats with milk/)).toBeVisible();
    await expect(preview).toHaveCSS("opacity", "1");
    await expectTargets(page);
    await scan(page, "reference preview");
  });

  for (const palette of ["budget", "midnight"] as const) {
    test(`the Journal page in ${palette} at 360`, async ({ page }) => {
      await openJournal(page);
      await usePalette(page, palette);
      await scan(page, `journal ${palette}`);
    });

    test(`the open writing line in ${palette} at 360`, async ({ page }) => {
      await openJournal(page);
      await usePalette(page, palette);
      await openWritingLine(page);
      await scan(page, `journal line ${palette}`);
    });
  }
});

test("list tabs still read as tabs", async ({ page }) => {
  await openLists(page);
  await expect(
    page.getByRole("tab", { name: tabs.main, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});
