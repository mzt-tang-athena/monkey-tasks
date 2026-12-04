import { expect, test } from "../fixtures";
import { capture, undated } from "../data";
import { noteText, putNote, returnToTab } from "../vault";
import { openMain, press, row } from "../locators";

/**
 * The vault in between: Dock is where every new note lands, and the
 * old folders still read until the move. The preview seed holds a task
 * in each home, so these checks run on the real read.
 */
test.describe("Dock and the old folders", () => {
  test("Main shows a row from each home", async ({ page }) => {
    await page.goto("/");
    await openMain(page);

    await expect(row(page, undated.first)).toBeVisible();
    await expect(row(page, undated.second)).toBeVisible();
  });

  test("a name in both places shows once, and the Dock copy is the one written", async ({
    page,
  }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(page, undated.second)).toBeVisible();

    // A leftover copy in the old folder, as a half-done move leaves.
    await putNote(
      page,
      "Tasks/Call Mum.md",
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nOld copy.\n',
    );
    await returnToTab(page);

    await expect(row(page, undated.second)).toHaveCount(1);
    await press(page, row(page, undated.second).getByRole("checkbox"));

    // The row the screen shows is the Dock note, so the tick writes it
    // and the old copy keeps its text.
    await expect
      .poll(() => noteText(page, undated.secondPath))
      .toContain("completed:");
    expect(await noteText(page, "Tasks/Call Mum.md")).not.toContain(
      "completed:",
    );
  });

  test("a capture lands in Dock", async ({ page }) => {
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
