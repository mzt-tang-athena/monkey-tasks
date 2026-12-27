import { expect, pauseClock, test } from "../fixtures";
import {
  colonCapture,
  outsideNote,
  sections,
  supplements,
  supplementsTick,
  undated,
} from "../data";
import {
  expectInSection,
  livePage,
  openCompleted,
  openMain,
  press,
  row,
  sectionHeader,
} from "../locators";
import {
  failNextWrite,
  notePaths,
  noteText,
  putNote,
  returnToTab,
  slowVaultAndFailWrite,
} from "../vault";

// The preview runs the same write path as the phone, on a memory vault
// (ticket 0051). These specs read the notes it writes.

test("a note written right after a load waits for the app's vault and lands in it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let firstInstalled: unknown;
    let released = false;
    Object.defineProperty(globalThis, "__vault", {
      get: () => (released ? firstInstalled : undefined),
      set: (vault) => {
        firstInstalled ??= vault;
      },
    });
    document.addEventListener("release the vault", () => {
      released = true;
    });
  });
  await page.goto("/");

  await Promise.all([
    putNote(page, outsideNote.path, outsideNote.text),
    page.evaluate(() => document.dispatchEvent(new Event("release the vault"))),
  ]);

  await openMain(page);
  await returnToTab(page);
  await expect(row(livePage(page), outsideNote.name)).toBeVisible();
});

test("a captured name with a colon keeps it after the vault is read again", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();

  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(colonCapture.typed);
  await page.getByRole("button", { name: "send task" }).click();
  await expect(row(livePage(page), colonCapture.typed)).toBeVisible();
  await expect.poll(() => noteText(page, colonCapture.note)).toContain(
    colonCapture.title,
  );

  // Another app adds a note, and the return to the tab reads the vault.
  // That note's row shows only once the read has landed.
  await putNote(page, outsideNote.path, outsideNote.text);
  await returnToTab(page);
  await expect(row(livePage(page), outsideNote.name)).toBeVisible();

  await expect(row(livePage(page), colonCapture.typed)).toBeVisible();
});

test("a tick on a repeating task makes its next occurrence a note", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), supplements)).toHaveCount(1);

  await press(page, row(livePage(page), supplements).getByRole("checkbox"));

  // The next occurrence is its own note, linked to this one (ADR 0027).
  await expect.poll(() => noteText(page, supplementsTick.next)).toContain(
    'recurrence previous: "[[Supplements]]"',
  );
  expect(await noteText(page, supplementsTick.next)).toContain(
    `due: ${supplementsTick.nextDue}`,
  );
  expect(await noteText(page, supplementsTick.note)).toContain(
    supplementsTick.completedPrefix,
  );
  // Today's row moves to a folded Completed. The next one waits for its
  // day, so the list shows it tomorrow, not now.
  await openCompleted(page);
  const done = row(livePage(page), supplements);
  await expect(done).toHaveCount(1);
  await expect(done.getByRole("checkbox")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expectInSection(done, sectionHeader(livePage(page), sections.completed));
});

test("a Retry on a tick that landed since makes no second next occurrence", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  const target = row(livePage(page), supplements);
  await expect(target).toHaveCount(1);
  const retry = page.getByRole("button", { name: "retry tick" });

  await failNextWrite(page, `${supplements}.md`);
  await press(page, target.getByRole("checkbox"));
  await expect(retry).toBeVisible();
  await expect(target.getByRole("checkbox")).toHaveAttribute(
    "aria-checked",
    "false",
  );

  // A second tap lands. The failure stays on the banner.
  await press(page, target.getByRole("checkbox"));
  await expect.poll(() => noteText(page, supplementsTick.next)).not.toBeNull();
  await expect(retry).toBeVisible();

  await retry.click();
  await expect(retry).toHaveCount(0);
  // Writes run one at a time in call order, so once a later tick lands,
  // the retry has run too.
  await press(page, row(livePage(page), undated.second).getByRole("checkbox"));
  await expect.poll(() => noteText(page, undated.secondPath)).toContain(
    "completed:",
  );

  expect(await notePaths(page, `Tasks/${supplements}`)).toEqual([
    supplementsTick.next,
    supplementsTick.note,
  ]);
});

test.describe("a slow vault and a failed write", () => {
  const latencyMs = 300;
  const name = undated.second;
  const fileName = `${name}.md`;
  const note = undated.secondPath;

  for (const from of ["the page query", "globalThis.__vault"] as const) {
    test(`tick at once and roll back, set from ${from}`, async ({
      page,
      reducedMotion,
    }) => {
      if (from === "the page query") {
        await page.goto(
          `/?latency=${latencyMs}&fail=${encodeURIComponent(`write:${fileName}`)}`,
        );
        await openMain(page);
        await expect(row(livePage(page), name)).toBeVisible();
      } else {
        await page.goto("/");
        await openMain(page);
        await expect(row(livePage(page), name)).toBeVisible();
        await slowVaultAndFailWrite(page, latencyMs, fileName);
      }
      const target = row(livePage(page), name);

      // With the clock stopped, the vault call waits until the test
      // moves the clock on. A short step lets the row render.
      await pauseClock(page);
      await target.getByRole("checkbox").click();
      await page.clock.runFor(50);

      if (reducedMotion === "reduce") {
        // A reduced-motion tick folds the row away at once.
        await expect(
          row(livePage(page), name),
          "the row ticks before the slow vault answers",
        ).toHaveCount(0);
      } else {
        // The wash holds the row in place, and it reads as done.
        await expect(
          target.getByRole("checkbox"),
          "the row ticks before the slow vault answers",
        ).toHaveAttribute("aria-checked", "true");
      }
      expect(await noteText(page, note)).not.toContain("completed:");

      await page.clock.runFor(latencyMs * 4);
      await page.clock.resume();

      await expect(page.getByText(`write failed: ${fileName}`)).toBeVisible();
      await expect(
        target.getByRole("checkbox"),
        "the failed write rolls the tick back",
      ).toHaveAttribute("aria-checked", "false");
      expect(await noteText(page, note)).not.toContain("completed:");
    });
  }
});

test("three ticks of a month-end task land on the last day of each month", async ({
  page,
}) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();

  // A bare monthly rule on the 31st, as another app writes it. The note
  // is overdue, so each next occurrence shows at once (ticket 0066).
  await putNote(
    page,
    "Tasks/Pay rent 2026-01-31.md",
    [
      "---",
      'kind: "[[tasks]]"',
      "created: 2025-12-01",
      'title: "Pay rent"',
      "due: 2026-01-31",
      "recurrence: FREQ=MONTHLY",
      "---",
      "",
    ].join("\n"),
  );
  await returnToTab(page);

  for (const due of ["2026-02-28", "2026-03-31", "2026-04-30"]) {
    // The tick regroups after its hold. Step the clock past it, so the
    // next press lands on a row that has stopped moving.
    await pauseClock(page);
    await press(
      page,
      row(livePage(page), "Pay rent").getByRole("checkbox", { checked: false }),
    );
    await page.clock.runFor(600);
    await page.clock.resume();
    await expect
      .poll(() => noteText(page, `Tasks/Pay rent ${due}.md`))
      .not.toBeNull();
    const text = await noteText(page, `Tasks/Pay rent ${due}.md`);
    expect(text).toContain(`due: ${due}`);
    expect(text).toContain("recurrence: FREQ=MONTHLY;BYMONTHDAY=-1");
  }
});
