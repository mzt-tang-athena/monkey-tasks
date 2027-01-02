import type { Dialog, Locator, Page } from "@playwright/test";
import { expect, pauseClock, test } from "../fixtures";
import { undated } from "../data";
import { listTab, livePage, openMain, press, row } from "../locators";
import {
  failNextCreate,
  failNextWrite,
  notePaths,
  noteText,
  putNote,
  returnToTab,
  slowVault,
} from "../vault";

const captureText = "Buy oat milk";
const SHORTER_THAN_A_SETTLED_RETURN_MS = 400;

const captureSheet = (page: Page) => page.getByRole("dialog", { name: "Add a task" });
const captureField = (page: Page) => page.getByPlaceholder("Add a task");
const noteField = (page: Page) => page.getByLabel("note text");
const target = (page: Page) => page.getByRole("button", { name: /^target list: / });

const taskName = (page: Page) => page.getByRole("textbox", { name: "Task name" });
const taskNote = (page: Page) => page.getByRole("textbox", { name: "Note", exact: true });

async function openTask(page: Page) {
  const name = undated.first;
  await openMain(page);
  await press(page, row(livePage(page), name).getByRole("button", { name }));
  await expect(taskName(page)).toHaveValue(name);
}

const noteBody = (page: Page) => page.getByLabel("note body");
const plainNote = "Inbox/declarative-vault-port.md";
const otherNote = "Inbox/202610260830.md";
const noteCard = (page: Page, path: string) =>
  page.getByTestId(`note-card:${path.replace("Inbox/", "")}`);

async function openInboxNote(page: Page, path = plainNote) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Inbox Notes", exact: true }).click();
  await noteCard(page, path).click();
  await expect(noteBody(page)).toBeVisible();
}

async function expectInbox(page: Page) {
  await expect(noteBody(page)).toHaveCount(0);
  await expect(noteCard(page, otherNote)).toBeVisible();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/inbox");
}

const startAgain = (page: Page) => page.goto("/");

async function startAgainAndCutItShort(page: Page) {
  await pauseClock(page);
  await startAgain(page);
  await expect
    .poll(async () => {
      await page.clock.runFor(SHORTER_THAN_A_SETTLED_RETURN_MS);
      return captureSheet(page).count();
    })
    .toBe(1);
  await expect(captureField(page)).toHaveValue(captureText);
  await page.reload();
  await page.clock.resume();
}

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

const hiddenCapture = (page: Page) =>
  page.getByRole("alert").filter({ hasText: captureText }).filter({ hasText: "is not added yet." });
const openHiddenCapture = (page: Page) =>
  page.getByRole("button", { name: "open the unsaved new task" }).click();

test("a link wins, and a message on its page opens the draft", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);

  await page.goto("/settings");

  await expect(hiddenCapture(page)).toBeInViewport({ ratio: 1 });
  await expect(captureSheet(page)).toHaveCount(0);
  await openHiddenCapture(page);
  await expect(captureField(page)).toHaveValue(captureText);
  await expect(hiddenCapture(page)).toHaveCount(0);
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
  await expect(hiddenCapture(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "add task" }).click();
  await expect(captureField(page)).toHaveValue(captureText);
  await closeCapture(page);
  await expect(hiddenCapture(page)).toHaveCount(0);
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
  await expect(hiddenCapture(page)).toHaveCount(0);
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

test("a start cut short opens no sheet, and a message opens the draft", async ({ page }) => {
  await page.goto("/");
  await typeCapture(page);

  await startAgainAndCutItShort(page);

  await expectNoSheet(page);
  await expect(hiddenCapture(page)).toBeInViewport({ ratio: 1 });
  await openHiddenCapture(page);
  await expect(captureField(page)).toHaveValue(captureText);
});

test("a task's name comes back over Lists, and saves when the sheet closes", async ({ page }) => {
  await page.goto("/");
  await openTask(page);
  await taskName(page).fill("Book the ferry");
  await startAgain(page);
  await expect(taskName(page)).toHaveValue("Book the ferry");
  expect(await noteText(page, undated.firstPath)).not.toBeNull();

  await page.getByRole("button", { name: "close the task" }).click({ position: { x: 10, y: 10 } });
  await openMain(page);
  await expect(row(livePage(page), "Book the ferry")).toBeVisible();
  await expect.poll(() => draftFiles(page)).toEqual([]);
});

test("a task's note comes back over its sheet, and saves on Done", async ({ page }) => {
  await page.goto("/");
  await openTask(page);
  await page.getByRole("dialog", { name: "Task" }).getByRole("button", { name: "add note" }).click();
  await taskNote(page).fill("Ask about bikes");

  await startAgain(page);

  await expect(taskNote(page)).toHaveValue("Ask about bikes");
  expect(await noteText(page, undated.firstPath)).not.toContain("Ask about bikes");
  await page.getByRole("button", { name: "done with the note" }).click();
  await expect.poll(() => noteText(page, undated.firstPath)).toContain("Ask about bikes");
  await expect.poll(() => draftFiles(page)).toEqual([]);
});

test("a task that is gone offers its text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await openTask(page);
  await taskName(page).fill("Book the ferry");
  const [draft] = await draftFiles(page);
  await page.evaluate((key) => {
    const kept = JSON.parse(localStorage.getItem(key) ?? "");
    kept.fields.uri += ".gone.md";
    kept.fields.base = "";
    localStorage.setItem(key, JSON.stringify(kept));
  }, draft);

  await startAgain(page);

  const copy = page.getByRole("button", { name: "copy the unsaved text" });
  await expect(copy).toBeVisible();
  await expect(taskName(page)).toHaveCount(0);
  await copy.click();
  await expect(copy).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Book the ferry");
  expect(await draftFiles(page)).toEqual([]);
});

test("a tick saves the name typed before it", async ({ page }) => {
  await page.goto("/");
  await openTask(page);
  await taskName(page).fill("Book the ferry");

  await page.getByRole("button", { name: "mark done" }).click();

  await expect
    .poll(async () => (await noteText(page, "Tasks/Book the ferry.md")) ?? "")
    .toContain("completed: 2026-10-26");
  await expect(taskName(page)).toHaveCount(0);
  await expect.poll(() => draftFiles(page)).toEqual([]);
});

const TOAST_MS = 5000;

async function clickAndLetGoUnderAnyDialog(page: Page, target: Locator, at: Position) {
  const opened = new Promise<Dialog>((resolve) => page.once("dialog", resolve));
  await target.hover({ position: at });
  const down = page.mouse.down();
  const dialog = await Promise.race([opened, down.then(() => null)]);
  const up = page.mouse.up();
  await dialog?.accept();
  await Promise.all([down, up]);
}

type Position = { x: number; y: number };

const renameNotice = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "links to the old name will not follow" });

for (const { does, button, at, saves } of [
  { does: "ticks the task", button: "mark done", at: { x: 22, y: 22 }, saves: "completed: 2026-10-26" },
  { does: "closes the sheet", button: "close the task", at: { x: 10, y: 10 }, saves: "created:" },
]) {
  test(`one click after a first rename ${does}, and the notice shows once`, async ({ page }) => {
    await page.goto("/");
    await openTask(page);
    await taskName(page).fill("Book the ferry");

    await clickAndLetGoUnderAnyDialog(page, page.getByRole("button", { name: button }), at);

    await expect(taskName(page)).toHaveCount(0);
    await expect
      .poll(async () => (await noteText(page, "Tasks/Book the ferry.md")) ?? "")
      .toContain(saves);
    await expect(renameNotice(page)).toBeVisible();
    await page.clock.fastForward(TOAST_MS);
    await expect(renameNotice(page)).toHaveCount(0);

    await press(page, row(livePage(page), undated.second).getByRole("button", { name: undated.second }));
    await taskName(page).fill("Oil the gate");
    await page.keyboard.press("Escape");
    await expect.poll(() => notePaths(page, "")).toContain("Dock/Oil the gate.md");
    await expect(taskName(page)).toHaveCount(0);
    await expect(renameNotice(page)).toHaveCount(0);
  });
}

test("the rename notice covers nothing on the open sheet, and shows once it closes", async ({
  page,
}) => {
  await page.goto("/");
  await openTask(page);
  await taskName(page).fill("Book the ferry");
  await taskName(page).blur();
  await expect.poll(() => draftFiles(page)).toEqual([]);

  await page.getByRole("button", { name: "add due date" }).click();
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect
    .poll(async () => (await noteText(page, "Tasks/Book the ferry.md")) ?? "")
    .toContain("due: 2026-10-27");
  await expect(renameNotice(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(taskName(page)).toHaveCount(0);
  await expect(renameNotice(page)).toBeVisible();
});

test("a rename that fails says nothing, and the next one that lands does", async ({ page }) => {
  await page.goto("/");
  await openTask(page);
  await failNextCreate(page, "Book the ferry.md");
  await taskName(page).fill("Book the ferry");
  await page.keyboard.press("Escape");
  await expect(unsavedToast(page)).toBeVisible();
  await expect(renameNotice(page)).toHaveCount(0);

  const other = undated.second;
  await press(page, row(livePage(page), other).getByRole("button", { name: other }));
  await taskName(page).fill("Oil the gate");
  await page.keyboard.press("Escape");
  await expect.poll(() => notePaths(page, "")).toContain("Dock/Oil the gate.md");
  await expect(renameNotice(page)).toBeVisible();
});

test("a second change saves while the first is still on its way", async ({ page }) => {
  await page.goto("/");
  await openTask(page);
  await slowVault(page, 400);
  await page.getByRole("button", { name: "add due date" }).click();
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.getByRole("button", { name: "Today", exact: true }).click();

  await expect.poll(() => noteText(page, undated.firstPath)).toContain("due: 2026-10-26");
});

test("an Inbox note's text comes back over the Inbox, and Back saves it", async ({ page }) => {
  await openInboxNote(page);
  const before = await noteText(page, plainNote);
  await noteBody(page).fill("Typed before the kill");

  await startAgain(page);

  await expect(noteBody(page)).toHaveValue("Typed before the kill");
  expect(await noteText(page, plainNote)).toBe(before);
  await page.goBack();
  await expectInbox(page);
  await expect(noteCard(page, plainNote)).toContainText("Typed before the kill");
  expect(await noteText(page, plainNote)).toBe(
    "---\nkind: resource\ncreated: 2026-09-24\n---\nTyped before the kill",
  );
  expect(await draftFiles(page)).toEqual([]);

  await startAgain(page);
  await expectNoSheet(page);
  await expect(noteBody(page)).toHaveCount(0);
});

test("Back leaves a note alone when nothing was typed", async ({ page }) => {
  await openInboxNote(page);
  const before = await noteText(page, plainNote);

  await page.goBack();

  await expectInbox(page);
  expect(await noteText(page, plainNote)).toBe(before);
});

test("Back stays on a note that clashes, and a second Back stays too", async ({ page }) => {
  await openInboxNote(page);
  await noteBody(page).fill("my draft");
  await putNote(page, plainNote, "changed by another app\n");

  for (let back = 1; back <= 2; back += 1) {
    await page.goBack();
    await expect(page.getByText("This note changed")).toBeVisible();
    await expect(noteBody(page)).toHaveValue("my draft");
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/^\/note\//);
  }
  expect(await noteText(page, plainNote)).toBe("changed by another app\n");

  await page.getByRole("button", { name: "reload the note, discarding the draft" }).click();
  await expect(noteBody(page)).toHaveValue("changed by another app\n");
  expect(await draftFiles(page)).toEqual([]);
  await page.goBack();
  await expectInbox(page);
});

test("Back stays on a note that fails to save, and Retry saves it", async ({ page }) => {
  await openInboxNote(page);
  await noteBody(page).fill("my draft");
  await failNextWrite(page, plainNote.replace("Inbox/", ""));

  await page.goBack();

  await expect(page.getByRole("alert")).toContainText("write failed");
  await expect(noteBody(page)).toHaveValue("my draft");
  await page.getByRole("button", { name: "retry saving the note" }).click();
  await expectInbox(page);
  expect(await noteText(page, plainNote)).toContain("my draft");
});

test("Cancel drops an Inbox edit for good", async ({ page }) => {
  await openInboxNote(page);
  const before = await noteText(page, plainNote);
  await noteBody(page).fill("not this");

  await page.getByRole("button", { name: "cancel editing" }).click();

  await expectInbox(page);
  expect(await noteText(page, plainNote)).toBe(before);
  expect(await draftFiles(page)).toEqual([]);
  await noteCard(page, plainNote).click();
  await expect(noteBody(page)).toHaveValue(/Declarative vault architecture/);
});

test("an Inbox note that is gone offers its text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openInboxNote(page);
  await noteBody(page).fill("Typed, then deleted elsewhere");
  const [draft] = await draftFiles(page);
  await page.evaluate((key) => {
    const kept = JSON.parse(localStorage.getItem(key) ?? "");
    kept.fields.uri += ".gone.md";
    kept.fields.fileName = "gone.md";
    localStorage.setItem(key, JSON.stringify(kept));
  }, draft);

  await startAgain(page);

  const copy = page.getByRole("button", { name: "copy the unsaved text" });
  await expect(copy).toBeVisible();
  await expect(page.getByText("That note is no longer in Inbox.")).toBeVisible();
  await copy.click();
  await expect(copy).toHaveCount(0);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Typed, then deleted elsewhere",
  );
  expect(await draftFiles(page)).toEqual([]);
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

const answers = [
  { button: "Keep mine", name: "Book the ferry" },
  { button: "Use theirs", name: "Book the night train" },
];
for (const { button, name } of answers) {
  test(`two devices rename a task, and ${button} saves one name for good`, async ({ page }) => {
    await page.goto("/");
    await openTask(page);
    const theirs = `${(await noteText(page, undated.firstPath)) ?? ""}`.replace(
      /^---\n/,
      "---\ntitle: Book the night train\n",
    );
    await putNote(page, undated.firstPath, theirs);
    await taskName(page).fill("Book the ferry");
    await taskName(page).blur();

    const banner = page.getByRole("alert").filter({ hasText: "Not saved." });
    await expect(banner).toContainText("Mine: Book the ferry");
    await expect(banner).toContainText("Theirs: Book the night train");
    expect(await noteText(page, undated.firstPath)).toBe(theirs);
    await banner.getByText(button, { exact: true }).click();

    await expect(banner).toHaveCount(0);
    await expect(taskName(page)).toHaveValue(name);
    await expect
      .poll(() => noteText(page, undated.firstPath))
      .toBe(theirs.replace("Book the night train", name));
    await expect.poll(() => draftFiles(page)).toEqual([]);
    await startAgain(page);
    await expectNoSheet(page);
    await expect(taskName(page)).toHaveCount(0);
  });
}

async function renameAndFail(page: Page) {
  await failNextCreate(page, "Book the ferry.md");
  await taskName(page).fill("Book the ferry");
  await page.getByRole("button", { name: "close the task" }).click({ position: { x: 10, y: 10 } });
}

const unsavedToast = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "is not saved." });

test("a name whose save fails after the sheet closes shows, and Open brings it back", async ({
  page,
}) => {
  await page.goto("/");
  await openTask(page);
  await renameAndFail(page);

  await expect(unsavedToast(page)).toContainText("Book the ferry");
  await expect(unsavedToast(page)).toBeInViewport({ ratio: 1 });
  await expect(taskName(page)).toHaveCount(0);

  await page.getByRole("button", { name: "open the unsaved task" }).click();
  await expect(taskName(page)).toHaveValue("Book the ferry");
  await expect(unsavedToast(page)).toHaveCount(0);
  await page.getByRole("button", { name: "retry save" }).click();
  await expect.poll(() => notePaths(page, "")).toContain("Tasks/Book the ferry.md");
  await expect(page.getByRole("button", { name: "retry save" })).toHaveCount(0);
});

test("a journal line that failed waits behind an unsaved task", async ({ page }) => {
  const lineToast = page.getByText(/Couldn't save the line\./);
  await page.goto("/");
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await failNextWrite(page, "2026-10-26.md");
  await page.getByRole("button", { name: "Tap to write" }).click();
  await page.getByLabel("journal line").pressSequentially("kept for retry");
  await page.getByLabel("journal line").press("Enter");
  await expect(lineToast).toBeVisible();

  await failNextWrite(page, "2026-10-26.md");
  await page.getByRole("tab", { name: "Lists", exact: true }).click();
  await openTask(page);
  await renameAndFail(page);
  await expect(unsavedToast(page)).toBeVisible();
  await page.getByRole("tab", { name: "Journal", exact: true }).click();
  await expect(unsavedToast(page)).toBeVisible();
  await expect(lineToast).toHaveCount(0);
  expect(await noteText(page, "Journal/Daily/2026-10-26.md")).not.toContain("kept for retry");

  await page.getByRole("button", { name: "discard the unsaved change" }).click();
  await expect(lineToast).toBeVisible();
});
