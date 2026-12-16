import { expect, test } from "../fixtures";
import { capture, undated } from "../data";
import { noteText } from "../vault";
import { openMain, press, row } from "../locators";

/**
 * The rows the page holds in its database. The preview seed holds a
 * task in each of the sample vault's old homes, and both show as rows.
 */
test.describe("the task database", () => {
  test("Main shows a row from each sample home", async ({ page }) => {
    await page.goto("/");
    await openMain(page);

    await expect(row(page, undated.first)).toBeVisible();
    await expect(row(page, undated.second)).toBeVisible();
  });

  test("a capture becomes a row, with its note in Tasks", async ({ page }) => {
    await page.goto("/");
    await openMain(page);

    await press(page, page.getByRole("button", { name: "add task" }));
    await page.getByPlaceholder("Add a task").fill(capture.typed);
    await press(page, page.getByRole("button", { name: "send task" }));

    await expect
      .poll(() => noteText(page, capture.path))
      .toContain('kind: "[[tasks]]"');
    await expect(row(page, capture.name)).toBeVisible();
  });
});
