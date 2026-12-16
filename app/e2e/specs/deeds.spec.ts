import { expect, test } from "../fixtures";
import { deeds } from "../data";
import { press, row, openMain } from "../locators";
import { noteText } from "../vault";

/**
 * A deed is a task with a status (ADR
 * `20261124-deeds-are-tasks-with-a-status`, narrowed by contracts ADR
 * `20261130-work-notes-name-their-kind`). The app reads `Deeds/` beside
 * `Tasks/`, Main shows only tasks, the planner shows a dated deed on
 * its day, and an edit keeps the deed kind. A read never writes, so
 * each note keeps its exact bytes.
 */

/** The seed's URL query, for the first load of a page. */
const query = `vault=${deeds.seed}`;

test.describe("deeds", () => {
  test("Main shows the plain task and no deed", async ({ page }) => {
    await page.goto(`/?${query}`);
    await openMain(page);
    await expect(row(page, deeds.plain)).toBeVisible();

    await expect(row(page, deeds.active)).toHaveCount(0);
    await expect(row(page, deeds.reference)).toHaveCount(0);
  });

  test("a dated deed shows on its day, and its row is unchanged", async ({
    page,
  }) => {
    await page.goto(`/planner?mode=day&day=${deeds.day}&${query}`);
    await expect(page.getByTestId("day-heading")).toBeVisible();

    await expect(row(page, deeds.active)).toBeVisible();
    await expect(row(page, deeds.reference)).toHaveCount(0);

    // A read writes nothing, and a reload finds the same rows.
    const before = await noteText(page, deeds.note);
    const reference = await noteText(page, deeds.referenceNote);
    expect(before).toContain('status: "[[active]]"');
    expect(before).toContain("Water the beds before the heat.");

    await page.reload();
    await expect(row(page, deeds.active)).toBeVisible();
    expect(await noteText(page, deeds.note)).toBe(before);
    expect(await noteText(page, deeds.referenceNote)).toBe(reference);
  });

  test("an edit of a deed keeps its kind and its properties", async ({
    page,
  }) => {
    await page.goto(`/planner?mode=day&day=${deeds.day}&${query}`);
    const deedRow = row(page, deeds.active);
    await press(page, deedRow.getByRole("button", { name: deeds.active }));

    const editor = page.getByRole("dialog", { name: "Task" });
    await expect(editor).toBeVisible();
    await press(page, editor.getByRole("button", { name: "add repeat" }));
    await press(page, page.getByRole("button", { name: "Weekly" }));

    await expect
      .poll(async () => noteText(page, deeds.note))
      .toContain('kind: "[[deeds]]"');

    const written = (await noteText(page, deeds.note)) as string;
    expect(written).toContain("recurrence: FREQ=WEEKLY");
    expect(written).toContain('status: "[[active]]"');
    expect(written).toContain('parent deed: "[[Garden]]"');
    expect(written).toContain('categories:\n  - "[[digital]]"');
    expect(written).toContain('types:\n  - "[[project]]"');
    expect(written).toContain('after:\n  - "[[Order things]]"');
    expect(written).toContain("Water the beds before the heat.");
    expect(written).not.toContain('kind: "[[tasks]]"');
  });
});
