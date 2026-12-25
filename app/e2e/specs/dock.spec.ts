import { expect, test } from "../fixtures";
import { capture, deeds, undated } from "../data";
import { noteText, putNote, returnToTab } from "../vault";
import { livePage, openMain, press, row } from "../locators";

/**
 * The vault in between: Dock is where every new note lands once it
 * exists, and the old folders still read until the move. The preview
 * seed holds a task in each home, so these checks run on the real read.
 */
test.describe("Dock and the old folders", () => {
  test("Main shows a row from each home", async ({ page }) => {
    await page.goto("/");
    await openMain(page);

    await expect(row(livePage(page), undated.first)).toBeVisible();
    await expect(row(livePage(page), undated.second)).toBeVisible();
  });

  test("a name in both places shows both rows, and a tick writes one", async ({
    page,
  }) => {
    await page.goto("/");
    await openMain(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();

    // A leftover copy in the old folder, as a half-done move leaves.
    await putNote(
      page,
      "Tasks/Call Mum.md",
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nOld copy.\n',
    );
    await returnToTab(page);

    const rows = row(livePage(page), undated.second);
    await expect(rows).toHaveCount(2);

    await press(page, rows.first().getByRole("checkbox"));

    // The tick reached one file. The other copy keeps its text, because
    // each row carries its own uri.
    await expect
      .poll(async () => {
        const texts = await Promise.all([
          noteText(page, undated.secondPath),
          noteText(page, "Tasks/Call Mum.md"),
        ]);
        return texts.filter((text) => text?.includes("completed:") ?? false)
          .length;
      })
      .toBe(1);
  });

  test("a capture lands in Dock when the vault has one", async ({ page }) => {
    await page.goto("/");
    await openMain(page);

    await press(page, page.getByRole("button", { name: "add task" }));
    await page.getByPlaceholder("Add a task").fill(capture.typed);
    await press(page, page.getByRole("button", { name: "send task" }));

    await expect
      .poll(() => noteText(page, capture.path))
      .toContain('kind: "[[tasks]]"');
    await expect(row(livePage(page), capture.name)).toBeVisible();
  });

  test("a capture lands in Tasks when the vault has no Dock", async ({ page }) => {
    await page.goto(`/?vault=${deeds.seed}`);
    await openMain(page);

    await press(page, page.getByRole("button", { name: "add task" }));
    await page.getByPlaceholder("Add a task").fill(capture.typed);
    await press(page, page.getByRole("button", { name: "send task" }));

    await expect
      .poll(() => noteText(page, `Tasks/${capture.name}.md`))
      .toContain('kind: "[[tasks]]"');
    await expect(row(livePage(page), capture.name)).toBeVisible();
  });
});
