import { expect, test } from "../fixtures";
import { capture, undated } from "../data";
import { livePage, openMain, press, row } from "../locators";
import type { Locator, Page } from "@playwright/test";

// ADR 0010 caps content at 720. On a 1280 wide window the column runs
// from 280 to 1000, and the floating chrome sits inside it.
const wide = { width: 1280, height: 800 };
const column = { left: (wide.width - 720) / 2, right: (wide.width + 720) / 2 };

/** Fail the next create of the captured note. */
async function failCapture(page: Page) {
  await page.evaluate((fileName) => {
    globalThis.__vault?.failNext("create", fileName);
  }, `${capture.name}.md`);
}

/** The bar is back in full: its tabs show, and Add opens the sheet. */
async function expectBarBack(page: Page) {
  await expect(page.getByRole("tab", { name: "Lists" })).toBeInViewport();
  await expect(page.getByRole("tab", { name: "Planner" })).toBeInViewport();
  const add = page.getByRole("button", { name: "add task" });
  await expect(add).toBeInViewport();
  await add.click({ timeout: 2000 });
  await expect(page.getByRole("dialog")).toHaveCount(1);
}

async function expectInColumn(target: Locator, what: string) {
  const box = await target.boundingBox();
  expect(box, `${what} is on screen`).not.toBeNull();
  expect(box!.x, `${what} starts inside the column`).toBeGreaterThanOrEqual(
    column.left - 1,
  );
  expect(
    box!.x + box!.width,
    `${what} ends inside the column`,
  ).toBeLessThanOrEqual(column.right + 1);
}

test.describe("the floating chrome on a wide window", () => {
  test.use({ viewport: wide });

  test("the bar row, the sheet and the toast sit inside the column", async ({
    page,
  }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();

    await expectInColumn(page.getByRole("tab", { name: "Lists" }), "the Lists tab");
    await expectInColumn(
      page.getByRole("button", { name: "add task" }),
      "the Add button",
    );

    await page.getByRole("button", { name: "add task" }).click();
    await page.getByPlaceholder("Add a task").fill(capture.typed);
    await expectInColumn(page.getByRole("dialog"), "the sheet");

    await failCapture(page);
    await page.getByRole("button", { name: "send task" }).click();
    await expectInColumn(
      page.getByRole("alert").filter({ hasText: "create failed" }),
      "the toast",
    );
  });

  test("the editor sheet sits inside the column", async ({ page }) => {
    await page.goto("/");
    await openMain(page);
    await press(page, row(livePage(page), undated.second));
    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(editor).toBeVisible();

    await expectInColumn(
      editor.getByRole("button", { name: /^change list/ }),
      "the list",
    );
    await expectInColumn(
      editor.getByRole("textbox", { name: "Task name" }),
      "the title",
    );
  });
});

test("a failed capture shows the toast, and Retry sends the same draft", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
  await failCapture(page);

  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(capture.typed);
  await page.getByRole("button", { name: "send task" }).click();

  await expect(page.getByText(`create failed: ${capture.name}.md`)).toBeVisible();
  await expect(row(livePage(page), capture.name)).toHaveCount(0);

  await page.getByRole("button", { name: "retry capture" }).click();
  await expect(row(livePage(page), capture.name)).toBeVisible();
  await expect(page.getByText(/create failed/)).toHaveCount(0);
});

test("a failed capture toast belongs to its tab and shows over no other screen", async ({
  page,
}) => {
  // The repair notice is an alert too, so the spec counts the toast.
  const toast = page.getByRole("alert").filter({ hasText: "create failed" });
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
  await failCapture(page);

  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(capture.typed);
  await page.getByRole("button", { name: "send task" }).click();
  await expect(toast).toHaveCount(1);

  // The editor opens over the tab. No toast floats over it. The row
  // sits below the fold, and a click that scrolls it in can land before
  // its press target is measured; `press` scrolls and waits a frame.
  await press(page, row(livePage(page), undated.second));
  // The capture sheet's name holds "task", and it can still be on its
  // way out, so the editor's name is read whole.
  const editor = page.getByRole("dialog", { name: "Task", exact: true });
  await expect(editor).toBeVisible();
  await expect(toast).toHaveCount(0);

  // Back on the tab, the toast is still there, with its draft.
  await page.getByRole("button", { name: "close the task" }).click();
  await expect(page.getByRole("dialog", { name: "Task", exact: true })).toHaveCount(0);
  await expect(toast).toHaveCount(1);

  // The other tab shows no toast of this tab.
  await page.getByRole("tab", { name: "Planner" }).click();
  await expect(toast).toHaveCount(0);
});

test.describe("the sheet belongs to its tab", () => {
  // The bar slides away under the open sheet, and the scrim covers the
  // screen, so the keyboard is the only way past the sheet. The screen
  // is hidden from roles while the sheet shows, so the specs find its
  // controls by label.
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await page.getByRole("button", { name: "add task" }).click();
    await page.getByPlaceholder("Add a task").fill(capture.typed);
    await expect(page.getByRole("dialog")).toHaveCount(1);
  });

  test("the screen behind the sheet cannot take focus", async ({ page }) => {
    // The sheet is modal: the screen behind it is inert, so a keyboard
    // cannot reach the nav under it. Escape closes the sheet first.
    const plannerTab = page.locator('[role="tab"][aria-label="Planner"]');
    await plannerTab.focus();
    await expect(plannerTab).not.toBeFocused();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByPlaceholder("Add a task")).toHaveCount(0);

    await page.getByRole("tab", { name: "Planner" }).click();
    await expect(page).toHaveURL(/\/planner$/);
    await page.getByRole("tab", { name: "Lists" }).click();
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await expectBarBack(page);
  });

  test("a row cannot take focus behind the sheet, and opens after it closes", async ({
    page,
  }) => {
    const open = row(livePage(page), undated.second).getByRole("button", { name: undated.second });
    await open.focus();
    await expect(open).not.toBeFocused();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The row is reachable again once the sheet leaves the tree.
    await expect
      .poll(async () => {
        await open.focus();
        return open.evaluate((element) => element === document.activeElement);
      })
      .toBe(true);
    await page.keyboard.press("Enter");

    await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
    await page.getByRole("button", { name: "close the task" }).click();
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expectBarBack(page);
  });
});

test("the planner's sheet belongs to its tab too", async ({ page }) => {
  await page.goto("/planner");
  await expect(page.getByTestId("day-heading")).toBeVisible();
  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(capture.typed);
  await expect(page.getByRole("dialog")).toHaveCount(1);

  const listsTab = page.locator('[role="tab"][aria-label="Lists"]');
  await listsTab.focus();
  await expect(listsTab).not.toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("tab", { name: "Lists" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("tab", { name: "Planner" })).toBeVisible();
  await page.getByRole("tab", { name: "Planner" }).click();
  await expect(page.getByTestId("day-heading")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expectBarBack(page);
});

test("Escape closes the sheet while the capture input has focus", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
  await page.getByRole("button", { name: "add task" }).click();
  const input = page.getByPlaceholder("Add a task");
  await input.fill(capture.typed);
  await expect(input).toBeFocused();

  await page.keyboard.press("Escape");

  await expect(page.getByRole("dialog")).toHaveCount(0);
});
