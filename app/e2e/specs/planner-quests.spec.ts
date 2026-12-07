import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { expectAbove, sectionHeader, press, row } from "../locators";
import { notePaths, noteText, putNote, returnToTab } from "../vault";

/**
 * Ticket 20261130-planner-quests. A quest is an optional plan with a
 * date: it never goes overdue, it fills a week chip slot only after
 * the owed tasks, it leaves a hollow ring when it has none, and a
 * picked day and Today group it under Optional. The Quests switch hides
 * every mark, and the Kind chip turns a task into a quest and back.
 */

const SEED = "default,quests";
const planner = (query: string) => `/planner?${query}&vault=${SEED}`;
const today = `/?vault=${SEED}`;

/** The vault-check binary, run on a note the editor just wrote. */
function vaultCheck(text: string, name: string): void {
  const root = mkdtempSync(join(tmpdir(), "quests-vault-"));
  try {
    execFileSync(
      "node",
      [
        join(
          process.cwd(),
          "../contracts/packages/schemas/dist/vault-check-bin.js",
        ),
        "--stdin",
        "--path",
        `Dock/${name}`,
        "--vault",
        root,
        "--block",
      ],
      { input: text, encoding: "utf8" },
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function openWeek(page: Page) {
  await page.goto(planner("mode=week"));
  await expect(page.getByTestId("week-view:spread")).toBeVisible();
}

test.describe("the week", () => {
  test("fills the chip slots with owed tasks first, then a quest", async ({
    page,
  }) => {
    await openWeek(page);

    // Monday holds three owed tasks and one quest. The two slots go to
    // owed tasks, the third owed task is the count, and the quest
    // leaves a hollow ring by the date.
    const monday = page.getByTestId("week-day:2026-10-26");
    await expect(monday).toContainText("Groceries: milk, eggs, oats");
    await expect(monday).toContainText("Plan weekend hike");
    await expect(monday).not.toContainText("Supplements");
    await expect(monday).not.toContainText("Figure drawing");
    await expect(
      page.getByRole("button", { name: "+1 more on Monday 26, open the day" }),
    ).toBeVisible();
    await expect(page.getByTestId("week-quest-ring:2026-10-26")).toBeVisible();

    // Saturday holds one owed task and one quest, so the quest takes
    // the free slot and leaves no ring.
    const saturday = page.getByTestId("week-day:2026-10-31");
    await expect(saturday).toContainText("Supplements");
    await expect(saturday).toContainText("Climbing social");
    await expect(page.getByTestId("week-quest-ring:2026-10-31")).toHaveCount(0);

    // A quest chip draws an outline, never a fill.
    const questChip = page.getByTestId("week-task:Climbing social");
    await expect(questChip).toBeVisible();
    await expect(
      page.getByTestId("week-quest-mark:Climbing social"),
    ).toBeVisible();
    await expect
      .poll(() =>
        questChip.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            borderStyle: style.borderStyle,
            background: style.backgroundColor,
          };
        }),
      )
      .toEqual({ borderStyle: "dashed", background: "rgba(0, 0, 0, 0)" });
  });

  test("counts no quest in the +N, and rings a hidden quest on a full day", async ({
    page,
  }) => {
    await openWeek(page);

    // Tuesday holds two owed tasks and one quest: no count, one ring.
    const tuesday = page.getByTestId("week-day:2026-10-27");
    await expect(tuesday).toContainText("Dentist appointment");
    await expect(tuesday).toContainText("Supplements");
    await expect(
      page.getByRole("button", { name: /more on Tuesday 27/ }),
    ).toHaveCount(0);
    await expect(page.getByTestId("week-quest-ring:2026-10-27")).toBeVisible();
  });

  test("names a hidden quest in its box", async ({ page }) => {
    await openWeek(page);

    await expect(
      page
        .getByTestId("week-day:2026-10-27")
        .getByTestId("week-quest-ring:2026-10-27"),
    ).toHaveAttribute("aria-label", "1 quest");
    await expect(
      page.getByRole("button", { name: /Tue.*27.*1 quest/ }),
    ).toBeVisible();
  });
});

test.describe("the Optional group in the chips form", () => {
  test("draws dashed pills, not rows", async ({ page }) => {
    await page.goto(planner("mode=day&day=2026-10-26"));
    await expect(page.getByTestId("day-heading")).toContainText("Monday 26");
    await press(page, page.getByRole("tab", { name: "pill form" }));

    const group = page.getByTestId("optional-group");
    await expect(group).toBeVisible();
    const chip = group.getByTestId("pill-chip:Figure drawing");
    await expect(chip).toBeVisible();
    await expect(group.getByRole("checkbox")).toHaveCount(0);
    await expect
      .poll(() =>
        chip.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            borderStyle: style.borderStyle,
            background: style.backgroundColor,
          };
        }),
      )
      .toEqual({ borderStyle: "dashed", background: "rgba(0, 0, 0, 0)" });
  });
});

test.describe("the month", () => {
  test("draws one dot and one ring, and counts tasks and quests apart", async ({
    page,
  }) => {
    await page.goto(planner("mode=month"));
    await expect(page.getByTestId("month-title")).toHaveText("October 2026");

    const monday = page.getByRole("gridcell", {
      name: "Monday 26, 3 tasks, 1 quest",
    });
    await expect(monday).toBeVisible();
    await expect(monday.getByTestId("month-dot")).toHaveCount(1);
    await expect(monday.getByTestId("month-ring")).toHaveCount(1);

    const saturday = page.getByRole("gridcell", {
      name: "Saturday 31, 1 task, 1 quest",
    });
    await expect(saturday.getByTestId("month-ring")).toHaveCount(1);

    // A day with no quest draws no ring.
    const wednesday = page.getByRole("gridcell", {
      name: "Wednesday 28, 2 tasks",
    });
    await expect(wednesday.getByTestId("month-ring")).toHaveCount(0);
  });

  test("leaves quests out until a day is picked, then groups them", async ({
    page,
  }) => {
    await page.goto(planner("mode=month"));
    await expect(page.getByTestId("month-title")).toHaveText("October 2026");

    // The unpicked list is owed work only.
    await expect(row(page, "Order printer paper")).toBeVisible();
    await expect(row(page, "Pottery drop-in")).toHaveCount(0);

    await press(page, page.getByRole("gridcell", { name: /^Thursday 29/ }));

    await expect(row(page, "Order printer paper")).toBeVisible();
    await expect(page.getByTestId("optional-group")).toBeVisible();
    await expect(row(page, "Pottery drop-in")).toBeVisible();
    await expect(sectionHeader(page, "Optional")).toBeVisible();
  });
});

test.describe("Today", () => {
  test("puts today's quest in Optional, never in Past", async ({ page }) => {
    await page.goto(today);
    await expect(row(page, "Figure drawing")).toBeVisible();

    const optional = sectionHeader(page, "Optional");
    await expect(optional).toBeVisible();
    await expect(row(page, "Figure drawing")).toBeVisible();

    // A recurring quest stored last week occurs today. It is optional,
    // so it joins Optional and reads no overdue word.
    await putNote(
      page,
      "Dock/Skipped drawing.md",
      '---\nkind: "[[quests]]"\ncreated: 2026-10-01\ndue: 2026-10-19T19:00\nrecurrence: FREQ=WEEKLY\n---\n',
    );
    await returnToTab(page);

    const skipped = row(page, "Skipped drawing");
    await expect(skipped).toBeVisible();
    await expect(skipped).not.toContainText("overdue");
    // It sits under Optional, below Past and Today, never in Past.
    await expectAbove(optional, skipped);
    await expectAbove(sectionHeader(page, "Past"), optional);
  });

  test("a tick on a skipped weekly quest records today and makes next week's quest", async ({
    page,
  }) => {
    await page.goto(today);
    await expect(row(page, "Figure drawing")).toBeVisible();
    await putNote(
      page,
      "Dock/Skipped drawing.md",
      '---\nkind: "[[quests]]"\ncreated: 2026-10-01\ndue: 2026-10-19T19:00\nrecurrence: FREQ=WEEKLY\n---\n',
    );
    await returnToTab(page);
    await expect(row(page, "Skipped drawing")).toBeVisible();

    await press(page, row(page, "Skipped drawing").getByRole("checkbox"));

    await expect
      .poll(() => noteText(page, "Dock/Skipped drawing.md"))
      .toContain("due: 2026-10-26T19:00");
    const own = (await noteText(page, "Dock/Skipped drawing.md")) ?? "";
    expect(own).toContain("completed: 2026-10-26T");
    expect(own).not.toContain("status:");

    await expect
      .poll(() => notePaths(page, "Dock/"))
      .toContain("Dock/Skipped drawing 2026-11-02.md");
    const next =
      (await noteText(page, "Dock/Skipped drawing 2026-11-02.md")) ?? "";
    expect(next).toContain('kind: "[[quests]]"');
    expect(next).toContain("due: 2026-11-02T19:00");
    expect(next).not.toContain("status:");
  });
});

test.describe("the Quests switch", () => {
  test("hides every quest mark, and stays off over a reload", async ({
    page,
  }) => {
    await page.goto(today);
    await expect(row(page, "Figure drawing")).toBeVisible();

    await press(page, page.getByRole("button", { name: "list menu" }));
    await press(page, page.getByRole("menuitem", { name: "Settings" }));
    const toggle = page.getByTestId("planner-switch:quests");
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await press(page, toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await page.reload();
    await expect(page.getByTestId("planner-switch:quests")).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await page.goto(planner("mode=week"));
    await expect(page.getByTestId("week-view:spread")).toBeVisible();
    await expect(
      page.getByTestId("week-quest-mark:Climbing social"),
    ).toHaveCount(0);
    await expect(page.getByTestId("week-quest-ring:2026-10-26")).toHaveCount(0);

    await page.goto(planner("mode=month"));
    await expect(page.getByTestId("month-title")).toBeVisible();
    await expect(page.getByTestId("month-ring")).toHaveCount(0);

    await page.goto(today);
    await expect(row(page, "Figure drawing")).toHaveCount(0);
    await expect(sectionHeader(page, "Optional")).toHaveCount(0);

    // Turn it back on for the rest of the suite.
    await page.goto("/settings");
    await press(page, page.getByTestId("planner-switch:quests"));
    await expect(page.getByTestId("planner-switch:quests")).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

test.describe("the Kind chip", () => {
  async function openPayWaterBill(page: Page) {
    await page.goto(planner("mode=day&day=2026-10-28"));
    await expect(page.getByTestId("day-heading")).toContainText("Wednesday 28");
    await expect(row(page, "Pay water bill")).toBeVisible();
    await press(
      page,
      row(page, "Pay water bill").getByRole("button", {
        name: /^Pay water bill/,
      }),
    );
    await expect(
      page.getByRole("button", { name: /^change kind/ }),
    ).toBeVisible();
  }

  async function pickKind(page: Page, name: "Task" | "Deed" | "Quest") {
    await press(page, page.getByRole("button", { name: /^change kind/ }));
    await press(page, page.getByRole("button", { name, exact: true }));
  }

  test("turns a task into a quest and back, then a deed, and every note passes vault-check", async ({
    page,
  }) => {
    await openPayWaterBill(page);

    await pickKind(page, "Quest");
    await expect
      .poll(() => noteText(page, "Tasks/Pay water bill.md"))
      .toContain('kind: "[[quests]]"');
    let text = (await noteText(page, "Tasks/Pay water bill.md")) ?? "";
    expect(text).not.toContain("status:");
    vaultCheck(text, "Pay water bill.md");

    await pickKind(page, "Task");
    await expect
      .poll(() => noteText(page, "Tasks/Pay water bill.md"))
      .toContain('kind: "[[tasks]]"');
    text = (await noteText(page, "Tasks/Pay water bill.md")) ?? "";
    expect(text).not.toContain("status:");
    vaultCheck(text, "Pay water bill.md");

    await pickKind(page, "Deed");
    await expect
      .poll(() => noteText(page, "Tasks/Pay water bill.md"))
      .toContain('status: "[[backlog]]"');
    text = (await noteText(page, "Tasks/Pay water bill.md")) ?? "";
    expect(text).toContain('kind: "[[deeds]]"');
    vaultCheck(text, "Pay water bill.md");
  });
});

test.describe("the week and month on a 360pt screen", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test("keeps the week boxes and the month marks on screen", async ({
    page,
  }) => {
    await openWeek(page);
    const saturday = await page
      .getByTestId("week-day:2026-10-31")
      .boundingBox();
    expect(saturday).not.toBeNull();
    expect(saturday!.x).toBeGreaterThanOrEqual(0);
    expect(saturday!.x + saturday!.width).toBeLessThanOrEqual(360);
    await expect(page.getByTestId("week-quest-ring:2026-10-26")).toBeVisible();

    await page.goto(planner("mode=month"));
    await expect(page.getByTestId("month-title")).toBeVisible();
    const ring = await page.getByTestId("month-ring").first().boundingBox();
    expect(ring).not.toBeNull();
    expect(ring!.x).toBeGreaterThanOrEqual(0);
    expect(ring!.x + ring!.width).toBeLessThanOrEqual(360);
  });
});
