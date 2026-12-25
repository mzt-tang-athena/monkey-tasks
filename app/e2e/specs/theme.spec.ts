import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { tomorrow, undated } from "../data";
import { livePage, openMain, press, row } from "../locators";
import { rgb, setTheme } from "../theme";
import { THEMES, type ThemeName } from "../../src/theme/palettes";

/**
 * Ticket 0083: the palette switches in place, and every palette holds
 * the same axe bar on every screen. The suite reaches the switch
 * through the same provider the phone uses, exposed as a test hook by
 * the exported web build.
 */

const names = Object.keys(THEMES) as ThemeName[];

async function expectColor(page: Page, testId: string, hex: string, where: string) {
  await expect
    .poll(
      () =>
        page
          .getByTestId(testId)
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      { message: where },
    )
    .toBe(rgb(hex));
}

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
      nodes: finding.nodes.map((node) => ({
        target: node.target.join(" "),
        html: node.html,
        why: node.any.map((check) => check.message),
      })),
    })),
    where,
  ).toEqual([]);
}

test.describe("runtime theme switch", () => {
  test("repaints Lists without a reload", async ({ page }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await expectColor(page, "lists-screen", THEMES.budget.paper, "before");

    // A reload would clear this marker.
    await page.evaluate(() => {
      (globalThis as { __alive?: string }).__alive = "yes";
    });
    await setTheme(page, "midnight");

    await expectColor(page, "lists-screen", THEMES.midnight.paper, "after");
    expect(
      await page.evaluate(() => (globalThis as { __alive?: string }).__alive),
    ).toBe("yes");
  });

  test("keeps the choice across a restart", async ({ page }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await setTheme(page, "clay");
    await expectColor(page, "lists-screen", THEMES.clay.paper, "before reload");

    await page.reload();
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();

    expect(
      await page.evaluate(() => localStorage.getItem("monkey-tasks.theme")),
    ).toBe("clay");
    await expectColor(page, "lists-screen", THEMES.clay.paper, "after reload");
  });

  test("keeps the scroll offset and the open capture sheet", async ({ page }) => {
    await page.goto("/planner");
    await expect(page.getByTestId("day-heading")).toBeVisible();
    await expectColor(page, "planner-screen", THEMES.budget.paper, "planner before");

    const scroller = page.getByTestId("timeline-scroller");
    // The DOM setter reads back at once; scrollTo animates on a frame.
    await scroller.evaluate((element) => {
      element.scrollTop = 140;
    });
    const offset = await scroller.evaluate((element) => element.scrollTop);
    expect(offset, "the timeline scrolls").toBeGreaterThan(0);

    await press(page, page.getByRole("button", { name: "add task" }));
    const dialog = page.getByRole("dialog", { name: "Add a task" });
    await expect(dialog).toBeVisible();
    await page.getByPlaceholder("Add a task").fill("still here");
    await expectColor(page, "planner-screen", THEMES.budget.paper, "sheet open");

    await setTheme(page, "midnight");

    await expect(dialog).toBeVisible();
    await expect(page.getByPlaceholder("Add a task")).toHaveValue("still here");
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(offset);
    await expectColor(page, "planner-screen", THEMES.midnight.paper, "planner after");
    await expect
      .poll(() => dialog.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe(rgb(THEMES.midnight.surface));
  });
});

test.describe("every palette", () => {
  // Six screens and six axe scans per palette. The default 30 seconds
  // was close before the journal joined the loop, so the budget grows
  // with the list.
  test.describe.configure({ timeout: 90_000 });
  for (const name of names) {
    test(`axe holds on every screen in ${name}`, async ({ page }) => {
      await page.goto("/");
      await openMain(page);
      await setTheme(page, name);
      await expect(row(livePage(page), undated.second)).toBeVisible();
      await scan(page, `${name} lists`);

      await page.goto("/planner");
      await expect(page.getByTestId("day-heading")).toBeVisible();
      await scan(page, `${name} planner day`);

      await page.getByRole("tab", { name: "Week", exact: true }).click();
      await expect(
        page.getByRole("button", { name: tomorrow.short }),
      ).toBeVisible();
      await scan(page, `${name} planner week`);

      await page.getByRole("tab", { name: "Month", exact: true }).click();
      await expect(page.getByTestId("month-title")).toBeVisible();
      await scan(page, `${name} planner month`);

      await page.goto("/journal");
      await expect(page.getByText("Woke up early, before the alarm")).toBeVisible();
      await scan(page, `${name} journal`);

      await page.goto("/");
      await openMain(page);
      await expect(row(livePage(page), undated.second)).toBeVisible();
      await press(
        page,
        row(livePage(page), undated.second).getByRole("button", { name: undated.second }),
      );
      const editor = page.getByRole("dialog", { name: "Task" });
      await expect(editor).toBeVisible();
      // The panel fades in. Scan it once it has landed.
      await expect(editor).toHaveCSS("opacity", "1");
      await scan(page, `${name} editor`, '[role="dialog"]');

      await page.goto("/");
      await openMain(page);
      await expect(row(livePage(page), undated.second)).toBeVisible();
      await press(page, page.getByRole("button", { name: "add task" }));
      const sheet = page.getByRole("dialog", { name: "Add a task" });
      await expect(sheet).toBeVisible();
      // The panel fades in. Mid-fade its text and ground are blended
      // with the page, so scan the sheet at rest.
      await expect(sheet).toHaveCSS("opacity", "1");
      // The page behind a modal is inert and dimmed on purpose, so the
      // sheet is the surface under test.
      await scan(page, `${name} capture sheet`, '[role="dialog"]');
    });
  }
});
