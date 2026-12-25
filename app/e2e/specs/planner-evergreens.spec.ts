import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { dragWith, pointOn, press as pressAt, type Input } from "../gestures";
import { listTab, livePage, openMain, press, row } from "../locators";
import {
  notePaths,
  noteText,
  putNote,
  returnToTab,
  vaultCheck,
} from "../vault";

/**
 * Ticket 20261130-planner-evergreens. An evergreen is a series note with
 * no rule: a practice the operator always wants to do. The planner draws
 * them in a strip, a drop on a day writes an owed task and leaves the
 * evergreen where it is, and the Kind chip turns a task into one.
 */

const SEED = "default,evergreens";
const planner = (query: string) => `/planner?${query}&vault=${SEED}`;
const NOVEL = "Dock/Read a novel.md";

const strip = (page: Page) => page.getByTestId("evergreen-strip");
const chip = (page: Page, name: string) =>
  page.getByTestId(`evergreen:${name}`);
const source = (page: Page, name: string) =>
  page.getByTestId(`evergreen-source:${name}`);

async function openWeek(page: Page) {
  await page.goto(planner("mode=week"));
  await expect(page.getByTestId("week-view:spread")).toBeVisible();
  await expect(chip(page, "Read a novel")).toBeVisible();
}

async function openEditor(page: Page, name: string) {
  await press(page, chip(page, name));
  await expect(
    page.getByRole("button", { name: /^change kind/ }),
  ).toBeVisible();
}

test.describe("the strip", () => {
  test("lists the evergreens in day, week and month", async ({ page }) => {
    for (const mode of ["day", "week", "month"]) {
      await page.goto(planner(`mode=${mode}`));
      await expect(chip(page, "Read a novel")).toBeVisible();
      await expect(chip(page, "Study an artist")).toBeVisible();
      await expect(chip(page, "Play a Steam game")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "new evergreen" }),
      ).toBeVisible();
    }
  });

  test("stays off Today, Main, the list tabs and the planner's days", async ({
    page,
  }) => {
    await page.goto(`/?vault=${SEED}`);
    await expect(row(livePage(page), "Plan weekend hike")).toBeVisible();
    await expect(row(livePage(page), "Read a novel")).toHaveCount(0);

    await openMain(page);
    await expect(row(livePage(page), "Call Mum")).toBeVisible();
    await expect(row(livePage(page), "Read a novel")).toHaveCount(0);

    await press(page, listTab(livePage(page), "Focus"));
    await expect(row(livePage(page), "Read a novel")).toHaveCount(0);

    await page.goto(planner("mode=week"));
    await expect(chip(page, "Read a novel")).toBeVisible();
    await expect(page.getByTestId("week-task:Read a novel")).toHaveCount(0);
    await expect(row(livePage(page), "Read a novel")).toHaveCount(0);
  });

  test("opens an evergreen in the task editor on a tap", async ({ page }) => {
    await openWeek(page);

    await openEditor(page, "Read a novel");

    await expect(
      page.getByRole("button", { name: /^change kind/ }),
    ).toContainText("Evergreen");
    await expect(page.getByLabel("Task name")).toHaveValue("Read a novel");
    await expect(
      page.getByRole("button", { name: "add due date" }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "add repeat" })).toHaveCount(
      0,
    );
  });
});

for (const input of ["mouse", "touch"] as Input[]) {
  test.describe(`a drop with the ${input}`, () => {
    test("on a week day writes a task, and two drops write two", async ({
      page,
    }) => {
      await openWeek(page);
      const before = await noteText(page, NOVEL);
      expect(before).not.toBeNull();

      await dragWith(
        page,
        input,
        source(page, "Read a novel"),
        page.getByTestId("week-day:2026-10-28"),
      );
      await expect
        .poll(() => notePaths(page, "Dock/Read a novel "))
        .toEqual(["Dock/Read a novel 2026-10-28.md"]);

      await dragWith(
        page,
        input,
        source(page, "Read a novel"),
        page.getByTestId("week-day:2026-10-29"),
      );
      await expect
        .poll(() => notePaths(page, "Dock/Read a novel "))
        .toEqual([
          "Dock/Read a novel 2026-10-28.md",
          "Dock/Read a novel 2026-10-29.md",
        ]);

      const wed =
        (await noteText(page, "Dock/Read a novel 2026-10-28.md")) ?? "";
      const thu =
        (await noteText(page, "Dock/Read a novel 2026-10-29.md")) ?? "";
      for (const [text, due] of [
        [wed, "2026-10-28"],
        [thu, "2026-10-29"],
      ]) {
        expect(text).toContain('kind: "[[tasks]]"');
        expect(text).toContain("title: Read a novel");
        expect(text).toContain(`due: ${due}`);
        expect(text).toContain('series: "[[Read a novel]]"');
        expect(text).not.toContain("recurrence");
      }
      vaultCheck(wed, "Read a novel 2026-10-28.md");
      vaultCheck(thu, "Read a novel 2026-10-29.md");

      await expect(chip(page, "Read a novel")).toBeVisible();
      expect(await noteText(page, NOVEL)).toBe(before);
      await expect(page.getByTestId("week-day:2026-10-28")).toContainText(
        "Read a novel",
      );
    });
  });
}

test.describe("a drop on the other surfaces", () => {
  test("on a month cell writes a task on that day", async ({ page }) => {
    await page.goto(planner("mode=month"));
    await expect(chip(page, "Study an artist")).toBeVisible();

    await dragWith(
      page,
      "mouse",
      source(page, "Study an artist"),
      page.getByRole("gridcell", { name: /^Thursday 29/ }),
    );

    await expect
      .poll(() => noteText(page, "Dock/Study an artist 2026-10-29.md"))
      .toContain("due: 2026-10-29");
    await expect(chip(page, "Study an artist")).toBeVisible();
  });

  test("on an hour row writes a task at that hour", async ({ page }) => {
    await page.goto(planner("mode=day&day=2026-10-27"));
    await expect(chip(page, "Play a Steam game")).toBeVisible();

    await dragWith(
      page,
      "mouse",
      source(page, "Play a Steam game"),
      page.getByTestId("timeline-hour:20"),
    );

    await expect
      .poll(() => noteText(page, "Dock/Play a Steam game 2026-10-27.md"))
      .toContain("due: 2026-10-27T20:00");
    await expect(chip(page, "Play a Steam game")).toBeVisible();
  });

  test("two drops on one day keep both notes", async ({ page }) => {
    await openWeek(page);
    const target = page.getByTestId("week-day:2026-10-30");

    await dragWith(page, "mouse", source(page, "Read a novel"), target);
    await expect
      .poll(() => notePaths(page, "Dock/Read a novel "))
      .toEqual(["Dock/Read a novel 2026-10-30.md"]);
    await dragWith(page, "mouse", source(page, "Read a novel"), target);

    await expect
      .poll(() => notePaths(page, "Dock/Read a novel "))
      .toEqual([
        "Dock/Read a novel 2026-10-30 2.md",
        "Dock/Read a novel 2026-10-30.md",
      ]);
  });
});

test.describe("a drag that is only a tap", () => {
  test("a press that moves nowhere writes nothing", async ({ page }) => {
    await openWeek(page);

    await press(page, chip(page, "Read a novel"));
    await expect(
      page.getByRole("button", { name: /^change kind/ }),
    ).toBeVisible();

    expect(await notePaths(page, "Dock/Read a novel ")).toEqual([]);
  });
});

test.describe("the Evergreens switch", () => {
  test("hides the strip, and stays off over a reload", async ({ page }) => {
    await page.goto(`/?vault=${SEED}`);
    await expect(row(livePage(page), "Plan weekend hike")).toBeVisible();
    await press(page, page.getByRole("button", { name: "list menu" }));
    await press(page, page.getByRole("menuitem", { name: "Settings" }));
    const toggle = page.getByTestId("planner-switch:evergreens");
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    await press(page, toggle);
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await page.reload();
    await expect(page.getByTestId("planner-switch:evergreens")).toHaveAttribute(
      "aria-checked",
      "false",
    );

    for (const mode of ["day", "week", "month"]) {
      await page.goto(planner(`mode=${mode}`));
      await expect(page.getByTestId("planner-header")).toBeVisible();
      await expect(strip(page)).toHaveCount(0);
      await expect(chip(page, "Read a novel")).toHaveCount(0);
    }

    // The quests switch is its own: a quest still shows.
    await page.goto("/settings");
    await press(page, page.getByTestId("planner-switch:evergreens"));
    await expect(page.getByTestId("planner-switch:evergreens")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.goto(planner("mode=week"));
    await expect(chip(page, "Read a novel")).toBeVisible();
  });
});

test.describe("retiring an evergreen", () => {
  test("completing one in the editor removes it from the strip", async ({
    page,
  }) => {
    await openWeek(page);
    await openEditor(page, "Study an artist");

    await press(page, page.getByRole("button", { name: "mark done" }));

    await expect(chip(page, "Study an artist")).toHaveCount(0);
    await expect
      .poll(() => noteText(page, "Dock/Study an artist.md"))
      .toContain("completed:");
    await expect(chip(page, "Read a novel")).toBeVisible();
  });

  test("deleting one in the editor removes it from the strip", async ({
    page,
  }) => {
    await openWeek(page);
    await openEditor(page, "Play a Steam game");

    await press(page, page.getByRole("button", { name: "task menu" }));
    await press(page, page.getByRole("menuitem", { name: "Delete" }));

    await expect(chip(page, "Play a Steam game")).toHaveCount(0);
    await expect
      .poll(() => noteText(page, "Dock/Play a Steam game.md"))
      .toBeNull();
    await expect(chip(page, "Read a novel")).toBeVisible();
  });
});

test.describe("the Kind chip", () => {
  const stretch =
    '---\nkind: "[[tasks]]"\ncreated: 2026-10-01\ndue: 2026-10-26T18:00\nrecurrence: FREQ=WEEKLY\nreminders:\n  - 2026-10-26T17:30\n---\n';

  test("turns a repeating task into an evergreen with no date and no rule", async ({
    page,
  }) => {
    await page.goto(planner("mode=day&day=2026-10-26"));
    await expect(chip(page, "Read a novel")).toBeVisible();
    await putNote(page, "Dock/Stretch.md", stretch);
    await returnToTab(page);
    await expect(row(livePage(page), "Stretch")).toBeVisible();

    await press(
      page,
      row(livePage(page), "Stretch").getByRole("button", { name: /^Stretch/ }),
    );
    await press(page, page.getByRole("button", { name: /^change kind/ }));
    await press(
      page,
      page.getByRole("button", { name: "Evergreen", exact: true }),
    );

    await expect
      .poll(() => noteText(page, "Dock/Stretch.md"))
      .toContain('kind: "[[series]]"');
    const text = (await noteText(page, "Dock/Stretch.md")) ?? "";
    expect(text).toContain('makes: "[[tasks]]"');
    expect(text).not.toContain("recurrence");
    expect(text).not.toContain("due:");
    expect(text).not.toContain("reminders");
    vaultCheck(text, "Stretch.md");

    await press(page, page.getByRole("button", { name: "close the task" }));
    await expect(chip(page, "Stretch")).toBeVisible();
    await expect(row(livePage(page), "Stretch")).toHaveCount(0);
  });

  test("turns an evergreen back into a task that needs no makes", async ({
    page,
  }) => {
    await openWeek(page);
    await openEditor(page, "Read a novel");

    await press(page, page.getByRole("button", { name: /^change kind/ }));
    await press(page, page.getByRole("button", { name: "Task", exact: true }));

    await expect
      .poll(() => noteText(page, NOVEL))
      .toContain('kind: "[[tasks]]"');
    const text = (await noteText(page, NOVEL)) ?? "";
    expect(text).not.toContain("makes");
    vaultCheck(text, "Read a novel.md");
  });
});

test.describe("add from the strip", () => {
  test("makes an evergreen that vault-check accepts", async ({ page }) => {
    await openWeek(page);

    await press(page, page.getByRole("button", { name: "new evergreen" }));
    const field = page.getByLabel("Evergreen name");
    await expect(field).toBeFocused();
    await field.pressSequentially("Practice piano", { delay: 100 });
    await press(page, page.getByRole("button", { name: "Add", exact: true }));

    await expect(chip(page, "Practice piano")).toBeVisible();
    await expect
      .poll(() => noteText(page, "Dock/Practice piano.md"))
      .toContain('kind: "[[series]]"');
    const text = (await noteText(page, "Dock/Practice piano.md")) ?? "";
    expect(text).toContain('makes: "[[tasks]]"');
    expect(text).not.toContain("due:");
    expect(text).not.toContain("recurrence");
    vaultCheck(text, "Practice piano.md");
  });

  test("offers no Add until the name has text", async ({ page }) => {
    await openWeek(page);

    await press(page, page.getByRole("button", { name: "new evergreen" }));

    await expect(
      page.getByRole("button", { name: "Add", exact: true }),
    ).toBeDisabled();
  });
});

test.describe("the strip on a 360pt screen", () => {
  test.use({ viewport: { width: 360, height: 640 } });

  const longName =
    "Read the whole of a very long novel about the sea every single evening";

  async function expectInside(page: Page, target: Locator) {
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  }

  for (const mode of ["day", "week", "month"]) {
    test(`keeps every chip inside the ${mode} pane`, async ({
      page,
    }, testInfo) => {
      await page.goto(planner(`mode=${mode}`));
      await expect(chip(page, "Read a novel")).toBeVisible();
      await putNote(
        page,
        `Dock/${longName}.md`,
        '---\nkind: "[[series]]"\ncreated: 2026-10-01\nmakes: "[[tasks]]"\n---\n',
      );
      await returnToTab(page);
      await expect(chip(page, longName)).toBeVisible();

      for (const target of [
        chip(page, "Read a novel"),
        chip(page, "Study an artist"),
        chip(page, "Play a Steam game"),
        chip(page, longName),
        page.getByRole("button", { name: "new evergreen" }),
      ]) {
        await expectInside(page, target);
      }
      await expectInside(page, strip(page));

      const dir = process.env.EVIDENCE_DIR;
      await page.screenshot({
        path: dir
          ? `${dir}/strip-360-${mode}-${testInfo.project.name}.png`
          : testInfo.outputPath(`strip-360-${mode}.png`),
      });
    });
  }
});

test.describe("the strip on a 360pt screen, tall", () => {
  // A phone that is tall enough for the month's list pane to show its
  // head: the strip sits under the calendar card.
  test.use({ viewport: { width: 360, height: 800 } });

  const longName =
    "Read the whole of a very long novel about the sea every single evening";

  for (const mode of ["day", "week", "month"]) {
    test(`shows the long name and the New chip in ${mode}`, async ({
      page,
    }, testInfo) => {
      await page.goto(planner(`mode=${mode}`));
      await expect(chip(page, "Read a novel")).toBeVisible();
      await putNote(
        page,
        `Dock/${longName}.md`,
        '---\nkind: "[[series]]"\ncreated: 2026-10-01\nmakes: "[[tasks]]"\n---\n',
      );
      await returnToTab(page);

      const long = chip(page, longName);
      const add = page.getByRole("button", { name: "new evergreen" });
      await expect(long).toBeVisible();
      await expect(add).toBeVisible();
      for (const target of [long, add]) {
        const box = await target.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(360);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(800);
      }

      const dir = process.env.EVIDENCE_DIR;
      await page.screenshot({
        path: dir
          ? `${dir}/strip-360-tall-${mode}-${testInfo.project.name}.png`
          : testInfo.outputPath(`strip-360-tall-${mode}.png`),
      });
    });
  }
});

test("a chip lifts a ghost while it is dragged", async ({ page }) => {
  await openWeek(page);
  const target = await pointOn(page, page.getByTestId("week-day:2026-10-28"));

  const pointer = await pressAt(page, "mouse", source(page, "Read a novel"));
  await pointer.moveTo(target);

  await expect(page.getByTestId("drag-ghost")).toBeVisible();
  await expect(page.getByTestId("drag-ghost")).toContainText("Read a novel");
  await pointer.up();
  await expect
    .poll(() => noteText(page, "Dock/Read a novel 2026-10-28.md"))
    .not.toBeNull();
});
