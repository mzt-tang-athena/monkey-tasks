import { expect, test } from "../fixtures";
import { capture, undated } from "../data";
import { expectInSection, livePage, openMain, row, sectionHeader, useDueOrder } from "../locators";

test("a capture with a date phrase lands on its day", async ({ page }) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
  await useDueOrder(page);

  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(capture.typed);

  // The chips read the parse before the send.
  await expect(page.getByText(capture.chipDay, { exact: true })).toBeVisible();
  await expect(page.getByText(capture.chipTime, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "send task" }).click();

  const landed = row(livePage(page), capture.name);
  await expect(landed).toBeVisible();
  await expect(landed).toContainText(capture.chipTime);
  await expectInSection(
    landed,
    sectionHeader(livePage(page), capture.section),
    sectionHeader(livePage(page), capture.nextSection),
  );
});
