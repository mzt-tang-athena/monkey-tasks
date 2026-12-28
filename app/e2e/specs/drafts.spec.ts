import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { listTab, livePage, openMain, row } from "../locators";
import { notePaths, noteText, putNote, returnToTab, slowVault } from "../vault";

const captureText = "Buy oat milk";

const captureSheet = (page: Page) => page.getByRole("dialog", { name: "Add a task" });
const captureField = (page: Page) => page.getByPlaceholder("Add a task");
const noteField = (page: Page) => page.getByLabel("note text");
const target = (page: Page) => page.getByRole("button", { name: /^target list: / });

const startAgain = (page: Page) => page.goto("/");

async function expectNoSheet(page: Page) {
  await expect(page.getByRole("button", { name: "add task" })).toBeVisible();
  await expect(captureSheet(page)).toHaveCount(0);
}

async function typeCapture(page: Page) {
  await page.getByRole("button", { name: "add task" }).click();
  await captureField(page).fill(captureText);
}

async function closeCapture(page: Page) {
  await page.getByRole("button", { name: "close capture" }).click({ position: { x: 10, y: 10 } });
  await expect(captureSheet(page)).toHaveCount(0);
}

async function captured(page: Page): Promise<string[]> {
  return (await notePaths(page, "")).filter((path) => path.includes(captureText));
}

const draftFiles = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith("monkey-tasks-draft-")),
  );

async function sendAndReadDue(page: Page): Promise<string | undefined> {
  await page.getByRole("button", { name: "send task" }).click();
  await expect.poll(() => captured(page)).toHaveLength(1);
  const [path] = await captured(page);
  return /^due: "?([\d-]+)/m.exec((await noteText(page, path)) ?? "")?.[1];
}

test("a capture comes back on its list, and saves once", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);
  await target(page).click();
  await expect(target(page)).not.toHaveAttribute("aria-label", "target list: Today");
  const picked = (await target(page).getAttribute("aria-label")) ?? "";

  await startAgain(page);

  await expect(captureField(page)).toHaveValue(captureText);
  await expect(target(page)).toHaveAttribute("aria-label", picked);
  expect(await captured(page)).toEqual([]);

  expect(await sendAndReadDue(page)).toBe("2026-10-26");
  await expect(captureSheet(page)).toHaveCount(0);
  await expect.poll(() => draftFiles(page)).toEqual([]);

  await startAgain(page);
  await expectNoSheet(page);
});

for (const { tab, path } of [
  { tab: "Lists", path: "/" },
  { tab: "the Planner", path: "/planner" },
]) {
  test(`three captures in a row on ${tab} go to the list picked for the first`, async ({ page }) => {
    await page.goto(path);
    await page.getByRole("button", { name: "add task" }).click();
    const first = (await target(page).getAttribute("aria-label")) ?? "";
    await target(page).click();
    await expect(target(page)).not.toHaveAttribute("aria-label", first);
    const picked = (await target(page).getAttribute("aria-label")) ?? "";
    await closeCapture(page);

    for (const name of ["Buy oat milk one", "Buy oat milk two", "Buy oat milk three"]) {
      await page.getByRole("button", { name: "add task" }).click();
      await expect(target(page)).toHaveAttribute("aria-label", picked);
      await captureField(page).fill(name);
      await page.getByRole("button", { name: "send task" }).click();
      await expect(captureSheet(page)).toHaveCount(0);
      await expect.poll(async () => (await captured(page)).join()).toContain(name);
    }
  });
}

test("a capture typed on Main comes back on Main, with no due day", async ({ page }) => {
  await page.goto("/");
  await openMain(page);
  await typeCapture(page);

  await startAgain(page);

  await expect(target(page)).toHaveAttribute("aria-label", "target list: Main");
  expect(await sendAndReadDue(page)).toBeUndefined();
  await expect(captureSheet(page)).toHaveCount(0);
  await expect(listTab(livePage(page), "Main")).toHaveAttribute("aria-selected", "true");
});

test("a capture typed on Today is due today when Main sends it", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);
  await closeCapture(page);
  await openMain(page);

  await page.getByRole("button", { name: "add task" }).click();

  await expect(target(page)).toHaveAttribute("aria-label", "target list: Today");
  expect(await sendAndReadDue(page)).toBe("2026-10-26");
});

test("a link wins, and the draft waits under Add", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);

  await page.goto("/planner?day=2026-10-28");

  await expect(page.getByTestId("day-heading")).toContainText("Wednesday 28");
  await page.getByRole("tab", { name: "Lists", exact: true }).click();
  await expect(page.getByTestId("lists-toolbar")).toBeVisible();
  await expect(page.getByTestId("day-heading")).toBeHidden();
  await expectNoSheet(page);
  await page.getByRole("button", { name: "add task" }).click();
  await expect(captureField(page)).toHaveValue(captureText);
});

test("a Planner capture comes back on its day", async ({ page }) => {
  await page.goto("/planner");
  await page.getByRole("tab", { name: "Wed 28", exact: true }).click();
  await expect(page.getByTestId("day-heading")).toContainText("Wednesday 28");
  await typeCapture(page);

  await startAgain(page);

  await expect(captureField(page)).toHaveValue(captureText);
  await expect(page.getByTestId("day-heading")).toContainText("Wednesday 28");
  expect(await sendAndReadDue(page)).toBe("2026-10-28");
});

test("a new note comes back on the Inbox with its title", async ({ page }) => {
  await page.goto("/inbox");
  await page.getByRole("button", { name: "add note" }).click();
  await page.getByRole("button", { name: "Add title" }).click();
  await page.getByPlaceholder("A name for the note").fill("Trip");
  await noteField(page).fill("Pack socks");

  await page.goto("/");

  await expect(noteField(page)).toHaveValue("Pack socks");
  await expect(page.getByPlaceholder("A name for the note")).toHaveValue("Trip");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/inbox");
});

test("a draft waits, closed, when the sheet was closed", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);
  await closeCapture(page);

  await startAgain(page);

  await expectNoSheet(page);
  await page.getByRole("button", { name: "add task" }).click();
  await expect(captureField(page)).toHaveValue(captureText);
});

test("a sheet that returned survives the vault's late first read", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);
  await startAgain(page);
  await expect(captureField(page)).toHaveValue(captureText);
  await putNote(
    page,
    "Dock/Arrived late.md",
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T08:00:00\ndue: 2026-10-26\n---\n',
  );
  await slowVault(page, 400);
  await returnToTab(page);

  await expect(row(livePage(page), "Arrived late")).toBeVisible();
  await expect(captureField(page)).toHaveValue(captureText);
});

test("a start cut short leaves the draft closed under Add", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);

  await startAgain(page);
  await page.reload();

  await expectNoSheet(page);
  await page.getByRole("button", { name: "add task" }).click();
  await expect(captureField(page)).toHaveValue(captureText);
});

test("a draft with bad values returns its text", async ({ page }) => {
  await page.goto("/");
  await expectNoSheet(page);
  await page.evaluate((text) => {
    const target = { kind: "list", name: "Gone" };
    const fields = { text, references: [1, "Gone"], target, day: "2026-99-99" };
    localStorage.setItem(
      "monkey-tasks-draft-capture-planner-1.json",
      JSON.stringify({ kind: "capture-planner", id: 1, open: true, fields }),
    );
  }, captureText);

  await startAgain(page);

  await expect(captureField(page)).toHaveValue(captureText);
  await closeCapture(page);
  await page.getByRole("tab", { name: "Lists", exact: true }).click();
  await expectNoSheet(page);
});
