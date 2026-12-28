import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { overdue, undated } from "../data";
import { livePage, openMain, press, row } from "../locators";
import { failNextCreate, failNextWrite, noteText } from "../vault";

const unsaved = (page: Page) => page.getByRole("alert").filter({ hasText: "is not saved." });
const discard = (page: Page) => page.getByRole("button", { name: "discard the unsaved change" });
const taskName = (page: Page) => page.getByRole("textbox", { name: "Task name" });
const closeTask = (page: Page) => page.keyboard.press("Escape");

async function openTask(page: Page, name: string) {
  await press(page, row(livePage(page), name).getByRole("button", { name }));
  await expect(taskName(page)).toHaveValue(name);
}

async function failRename(page: Page, from: string, to: string) {
  await openTask(page, from);
  await failNextCreate(page, `${to}.md`);
  await taskName(page).fill(to);
  await closeTask(page);
  await expect(unsaved(page)).toContainText(to);
}

async function failBoth(page: Page) {
  await page.goto("/");
  await openMain(page);
  await failRename(page, undated.first, "Book the ferry");
  await failRename(page, undated.second, "Oil the gate");
  await expect(unsaved(page)).toContainText("1 more not saved.");
}

async function middleOf(target: Locator) {
  const box = await target.boundingBox();
  if (box == null) {
    throw new Error("the button is not on the page");
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const taskDrafts = (page: Page) =>
  page.evaluate(
    () => Object.keys(localStorage).filter((key) => key.startsWith("monkey-tasks-draft-task")).length,
  );

test("two quick taps on Discard drop one task's change, and a later key press drops the next", async ({
  page,
}) => {
  await failBoth(page);
  await expect(discard(page)).toBeEnabled();
  const { x, y } = await middleOf(discard(page));
  await page.mouse.click(x, y);
  await page.mouse.click(x, y);

  await expect(unsaved(page)).toContainText("Book the ferry");
  expect(await taskDrafts(page)).toBe(1);

  await expect(discard(page)).toBeEnabled();
  await discard(page).focus();
  await page.keyboard.press("Enter");
  await expect(unsaved(page)).toHaveCount(0);
  expect(await taskDrafts(page)).toBe(0);
});

test("both failures show again after a restart, the last to fail first", async ({ page }) => {
  await failBoth(page);
  await page.goto("/");
  await expect(taskName(page)).toHaveValue("Oil the gate");
  await failNextCreate(page, "Oil the gate.md");
  await closeTask(page);

  await expect(unsaved(page)).toContainText("Oil the gate");
  await expect(unsaved(page)).toContainText("1 more not saved.");
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await discard(page).click();
  await expect(unsaved(page)).toContainText("Book the ferry");
  await page.getByRole("button", { name: "open the unsaved task" }).click();
  await expect(taskName(page)).toHaveValue("Book the ferry");
});

const plainNote = "Inbox/declarative-vault-port.md";
const noteMessage = (page: Page) => page.getByRole("alert").filter({ hasText: "did not save." });

async function startWithAFailedNote(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Inbox Notes", exact: true }).click();
  await page.getByTestId("note-card:declarative-vault-port.md").click();
  await page.getByLabel("note body").fill("typed on the bus");
  await failNextWrite(page, "declarative-vault-port.md");
  await page.getByRole("button", { name: "save note" }).click();
  await expect(page.getByRole("button", { name: "retry saving the note" })).toBeVisible();
  await page.evaluate(() => {
    for (const [key, text] of Object.entries(localStorage)) {
      if (key.startsWith("monkey-tasks-draft-")) {
        localStorage.setItem(key, JSON.stringify({ ...JSON.parse(text), open: false }));
      }
    }
  });
  await page.goto("/");
  await openMain(page);
  await expect(noteMessage(page)).toBeInViewport({ ratio: 1 });
}

test("a failed note does not hide a failed capture's Retry", async ({ page }) => {
  await startWithAFailedNote(page);
  await failNextCreate(page, "Water the ferns.md");
  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill("Water the ferns");
  await page.getByRole("button", { name: "send task" }).click();

  const retry = page.getByRole("button", { name: "retry capture" });
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("1 more not saved.")).toBeVisible();
  await expect(noteMessage(page)).toHaveCount(0);
  await retry.click();
  await expect(row(livePage(page), "Water the ferns")).toBeVisible();

  await expect(noteMessage(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "open the unsaved note" }).click();
  await expect(page.getByLabel("note body")).toHaveValue("typed on the bus");
  await page.getByRole("button", { name: "save note" }).click();
  await expect.poll(() => noteText(page, plainNote)).toContain("typed on the bus");
  await expect(noteMessage(page)).toHaveCount(0);
});

test("a failed note does not hide a deleted task's Undo", async ({ page }) => {
  await startWithAFailedNote(page);
  await openTask(page, undated.first);
  await page.getByRole("button", { name: "task menu" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();

  const undo = page.getByRole("button", { name: "undo delete" });
  await expect(undo).toBeInViewport({ ratio: 1 });
  await expect(noteMessage(page)).toBeInViewport({ ratio: 1 });
  await expect(row(livePage(page), undated.first)).toHaveCount(0);
  await undo.click();
  await expect(row(livePage(page), undated.first)).toBeVisible();
  await expect(noteMessage(page)).toBeVisible();
});

for (const scale of [1, 2]) {
  test(`an Undo leaves the message whole at 320 px with text at ${scale * 100}%`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await failBoth(page);
    await openTask(page, overdue.name);
    await page.getByRole("button", { name: "task menu" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const undo = page.getByRole("alert").filter({ hasText: "Task deleted" });
    await expect(undo).toBeVisible();
    await page.getByRole("alert").evaluateAll((toasts, by) => {
      for (const text of toasts.flatMap((toast) => [...toast.querySelectorAll<HTMLElement>("[dir=auto]")])) {
        const { fontSize, lineHeight } = getComputedStyle(text);
        text.style.fontSize = `${parseFloat(fontSize) * by}px`;
        text.style.lineHeight = `${parseFloat(lineHeight) * by}px`;
      }
    }, scale);

    const tabs = page.getByRole("tab", { name: "Lists", exact: true });
    await expect
      .poll(async () => {
        const [entry, short, bar] = await Promise.all(
          [unsaved(page), undo, tabs].map((each) => each.boundingBox()),
        );
        return entry != null && short != null && bar != null
          ? {
              undoAboveEntry: short.y + short.height <= entry.y,
              entryAboveTabs: entry.y + entry.height <= bar.y,
            }
          : null;
      })
      .toEqual({ undoAboveEntry: true, entryAboveTabs: true });
    for (const part of [
      unsaved(page),
      undo,
      discard(page),
      page.getByRole("button", { name: "open the unsaved task" }),
      page.getByRole("button", { name: "undo delete" }),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    for (const words of ["is not saved.", "1 more not saved."]) {
      const cut = await unsaved(page)
        .getByText(words, { exact: true })
        .evaluate((node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight);
      expect(cut).toBe(false);
    }
    await page.screenshot({ path: test.info().outputPath("toasts.png") });
  });
}
