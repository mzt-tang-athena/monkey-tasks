import type { Page } from "@playwright/test";
import { expect, pauseClock, test } from "../fixtures";
import { sections, supplements, tomorrow, undated } from "../data";
import {
  dragPx,
  expectTouchAction,
  holdDrag,
  pointOn,
  press,
  type Input,
} from "../gestures";
import { commitsThatWentBack, sampleCommits } from "../commits";
import {
  expectAbove,
  expectBefore,
  listTab,
  livePage,
  openCompleted,
  openMain,
  row,
  sectionHeader,
  useDueOrder,
} from "../locators";
import { noteText } from "../vault";

/**
 * Ticket 0060: the row reorder, the tick hold and the capture landing
 * on the UI thread. A scenario that needs a particular input runs once
 * with the mouse and once with CDP touch.
 */

const inputs: Input[] = ["mouse", "touch"];

const captured = "Send invoice";
const apples = "Groceries: milk, eggs, oats";

async function openDueMain(page: Page) {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
  await useDueOrder(page);
}

async function openMyOrder(page: Page) {
  await openDueMain(page);
  await page.getByRole("button", { name: "sort list" }).click();
  await page.getByRole("radio", { name: "My order Drag rows to sort" }).click();
  await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));
}

/** The `order` a note carries, read back from the vault. */
async function writtenOrder(page: Page, path: string): Promise<number | null> {
  const text = await noteText(page, path);
  const match = /^order: (\d+)$/m.exec(text ?? "");
  return match == null ? null : Number(match[1]);
}

/** The item's own translateY, in px. The surface animates only this. */
async function offsetOf(page: Page, name: string): Promise<number> {
  return page.getByTestId(`reorder-item:${name}`).evaluate((element) => {
    const value = getComputedStyle(element).transform;
    return value === "none" ? 0 : new DOMMatrixReadOnly(value).f;
  });
}

/** Every item's offset, so a test can prove a drop left no residue. */
async function offsets(page: Page): Promise<{ name: string; y: number }[]> {
  return page.getByTestId(/^reorder-item:/).evaluateAll((elements) =>
    elements.map((element) => {
      const value = getComputedStyle(element).transform;
      return {
        name: element.getAttribute("data-testid") ?? "",
        y: value === "none" ? 0 : new DOMMatrixReadOnly(value).f,
      };
    }),
  );
}

async function expectResting(page: Page) {
  await expect
    .poll(async () => (await offsets(page)).every((item) => Math.abs(item.y) < 1))
    .toBe(true);
}

/** A row's effective opacity: its own and every ancestor's, so the
    landing's wrapper counts too. */
function watchRow(page: Page, name: string) {
  return page.evaluate((name) => {
    const key = `task-row:${name}`;
    const seen = window as unknown as {
      watch: { log: number[]; observer: MutationObserver };
    };
    const opacityOf = (node: HTMLElement) => {
      let value = 1;
      let element: HTMLElement | null = node;
      while (element != null && element !== document.body) {
        value = Math.min(value, Number(getComputedStyle(element).opacity));
        element = element.parentElement as HTMLElement | null;
      }
      return value;
    };
    const record = (node: HTMLElement) => {
      // The first painted frame after the mount.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => seen.watch.log.push(opacityOf(node)));
      });
    };
    const observer = new MutationObserver((records) => {
      for (const entry of records) {
        for (const node of entry.addedNodes) {
          if (!(node instanceof HTMLElement)) {
            continue;
          }
          if (node.getAttribute("data-testid") === key) {
            record(node);
          }
          for (const inner of node.querySelectorAll(
            `[data-testid="${key}"]`,
          )) {
            record(inner as HTMLElement);
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    seen.watch = { log: [], observer };
  }, name);
}

/** The row's settled opacity: a Completed row recedes to 0.55. */
async function restingOpacity(page: Page, name: string): Promise<number> {
  await page.waitForTimeout(400);
  return row(livePage(page), name).evaluate((element) => {
    let value = 1;
    let node: HTMLElement | null = element as HTMLElement;
    while (node != null && node !== document.body) {
      value = Math.min(value, Number(getComputedStyle(node).opacity));
      node = node.parentElement as HTMLElement | null;
    }
    return value;
  });
}

async function stopWatch(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const seen = window as unknown as {
      watch: { log: number[]; observer: MutationObserver };
    };
    seen.watch.observer.disconnect();
    return seen.watch.log;
  });
}

async function capture(page: Page, typed: string, name: string) {
  await page.getByRole("button", { name: "add task" }).click();
  await page.getByPlaceholder("Add a task").fill(typed);
  await page.getByRole("button", { name: "send task" }).click();
  await expect(row(livePage(page), name)).toBeVisible();
}

const tickButton = (page: Page, name: string) =>
  row(livePage(page), name).getByRole("checkbox");

test("the pager keeps pan-y and the grip takes none", async ({ page }) => {
  await openMyOrder(page);
  await expectTouchAction(page.getByTestId("list-pager"), "pan-y");
  await expectTouchAction(
    page.getByTestId(`reorder-grip:${undated.second}`),
    "none",
  );
});

test("a tick that empties a group keeps the rows below connected", async ({
  page,
}) => {
  await openDueMain(page);
  const below = await row(livePage(page), undated.first).elementHandle();
  expect(below).not.toBeNull();

  // Dentist appointment is Tomorrow's only row, so ticking it empties
  // the group above No date.
  await tickButton(page, "Dentist appointment").click();
  await expect(sectionHeader(livePage(page), "Tomorrow")).toHaveCount(0);

  expect(
    await below!.evaluate((element) => element.isConnected),
    "the rows below the emptied group kept their nodes",
  ).toBe(true);
});

test.describe("the drop", () => {
  for (const input of inputs) {
    test(`a released crossing lands in the shown slot with every row at rest, ${input}`, async ({
      page,
    }) => {
      await openMyOrder(page);
      await row(livePage(page), undated.second).scrollIntoViewIfNeeded();
      const height = (await row(livePage(page), undated.first).boundingBox())?.height ?? 0;
      const point = await pointOn(page, row(livePage(page), undated.first), "upper");

      const pointer = await press(
        page,
        input,
        page.getByTestId(`reorder-grip:${undated.second}`),
        { holdMs: 0 },
      );
      await pointer.moveTo(point);
      await expect
        .poll(() => offsetOf(page, undated.second))
        .toBeLessThan(-Math.max(1, height / 2));
      await pointer.up();

      await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
      await expectResting(page);
    });

    test(`a drop at the moment the offset equals the slot reorders, ${input}`, async ({
      page,
    }) => {
      await openMyOrder(page);
      await row(livePage(page), undated.second).scrollIntoViewIfNeeded();
      const first = await row(livePage(page), undated.first).boundingBox();
      const second = await row(livePage(page), undated.second).boundingBox();
      if (first == null || second == null) {
        throw new Error("the two rows have no boxes");
      }
      const point = {
        x: first.x + first.width / 2,
        y: first.y + first.height / 2,
      };

      const pointer = await press(
        page,
        input,
        page.getByTestId(`reorder-grip:${undated.second}`),
        { holdMs: 0 },
      );
      await pointer.moveTo(point);
      await expect
        .poll(() => offsetOf(page, undated.second))
        .toBeLessThan(-first.height + 1);
      await pointer.up();

      await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
      await expectResting(page);
    });

    test(`a drag away and back drops in place with no toggle, ${input}`, async ({
      page,
    }) => {
      await openMyOrder(page);
      const start = await pointOn(page, row(livePage(page), undated.second));
      const away = await pointOn(page, row(livePage(page), undated.first), "upper");
      const before = await row(livePage(page), undated.first)
        .getByRole("checkbox")
        .getAttribute("aria-checked");

      const pointer = await press(
        page,
        input,
        page.getByTestId(`reorder-grip:${undated.second}`),
        { holdMs: 0 },
      );
      await pointer.moveTo(away);
      await expect
        .poll(async () => Math.abs(await offsetOf(page, undated.second)))
        .toBeGreaterThan(1);
      await pointer.moveTo(start);
      await expect.poll(() => offsetOf(page, undated.second)).toBe(0);
      await pointer.up();

      await expect(page).toHaveURL("/");
      await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));
      expect(
        await row(livePage(page), undated.first)
          .getByRole("checkbox")
          .getAttribute("aria-checked"),
      ).toBe(before);
      await expectResting(page);
    });
  }

  test("a drop never draws the old order again", async ({ page }) => {
    // Ticket 20261126-drop-flickers-the-old-order: the surface cleared
    // its shifts in the drop's own commit, and the rows the write moved
    // reached React a task later, so one commit drew the old order.
    await openMyOrder(page);
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await row(livePage(page), undated.second).scrollIntoViewIfNeeded();
    const point = await pointOn(page, row(livePage(page), undated.first), "upper");
    const read = await sampleCommits(page, "reorder-item:");
    const pointer = await press(
      page,
      "mouse",
      page.getByTestId(`reorder-grip:${undated.second}`),
      { holdMs: 0 },
    );
    await pointer.moveTo(point);
    // A paused clock holds the write's cache notification, so the
    // drop's own commit always draws before the new order can.
    await pauseClock(page);
    await pointer.up();
    await expect(page.getByTestId("drag-ghost")).toHaveCount(0);
    await page.clock.resume();
    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
    await expectResting(page);
    await pauseClock(page);
    const commits = await read();
    expect(commitsThatWentBack(commits)).toEqual([]);
  });

  test("a grip drop writes the new order to the notes", async ({ page }) => {
    await openMyOrder(page);
    await holdDrag(
      page,
      page.getByTestId(`reorder-grip:${undated.second}`),
      row(livePage(page), undated.first),
      { at: "upper", holdMs: 0 },
    );

    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
    await expect
      .poll(() => noteText(page, undated.secondPath))
      .toContain("order: 1");
    await expect
      .poll(() => noteText(page, undated.firstPath))
      .toContain("order: 2");
  });

  test("a drop across an old date section renumbers the whole tab", async ({
    page,
  }) => {
    await openMyOrder(page);
    // Dentist appointment used to sit under "Tomorrow", and Book train
    // tickets home under "No date". My order draws one group, so the
    // drop lands anywhere and numbers the open rows 1 to n.
    await holdDrag(
      page,
      page.getByTestId(`reorder-grip:${tomorrow.task}`),
      row(livePage(page), undated.first),
      { at: "upper", holdMs: 0 },
    );

    await expectAbove(row(livePage(page), tomorrow.task), row(livePage(page), undated.first));
    await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));

    await expect.poll(() => writtenOrder(page, `Tasks/${tomorrow.task}.md`)).toBe(1);
    await expect.poll(() => writtenOrder(page, undated.firstPath)).toBe(2);
    await expect.poll(() => writtenOrder(page, undated.secondPath)).toBe(3);
    await expect
      .poll(
        () => writtenOrder(page, "Tasks/Water the plants.md"),
        "the last open row closes the tab at n",
      )
      .toBe(12);
  });

  test("a tick that lands mid-drag leaves the drop where the row was shown", async ({
    page,
  }) => {
    // Ticket 20261111-reorder-during-a-tick-hold: the ticked row leaves
    // the group between pick-up and drop. The drop then reads the
    // pickup's data indexes off a group that no longer has it, so the
    // row below the held one takes the top slot.
    await openMyOrder(page);
    await row(livePage(page), tomorrow.task).scrollIntoViewIfNeeded();
    const height = (await row(livePage(page), undated.first).boundingBox())?.height ?? 0;
    const point = await pointOn(page, row(livePage(page), undated.first), "upper");

    const pointer = await press(
      page,
      "mouse",
      page.getByTestId(`reorder-grip:${tomorrow.task}`),
      { holdMs: 0 },
    );
    await pointer.moveTo(point);
    await expect(page.getByTestId("drag-ghost")).toBeVisible();
    await expect
      .poll(() => offsetOf(page, tomorrow.task))
      .toBeLessThan(-Math.max(1, height / 2));

    // A second finger ticks the row above the held one. Its press is
    // its own pointer down, so it also disarms the drag's click guard.
    // The tick's hold ends here, and its row leaves the group.
    await page.evaluate((name) => {
      const button = document.querySelector(
        `[data-testid="task-row:${name}"] [role="checkbox"]`,
      );
      if (button == null) {
        throw new Error("no tick button");
      }
      button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      (button as HTMLElement).click();
    }, undated.second);
    await expect(
      row(livePage(page), undated.second),
      "the ticked row left the group under the drag",
    ).toHaveCount(0);

    await pointer.up();

    await expectAbove(row(livePage(page), tomorrow.task), row(livePage(page), undated.first));
    await expect.poll(() => writtenOrder(page, `Tasks/${tomorrow.task}.md`)).toBe(1);
    await expect.poll(() => writtenOrder(page, undated.firstPath)).toBe(2);
  });

  test("a row moves from the top of the tab to the bottom and back", async ({
    page,
  }) => {
    await openMyOrder(page);
    // The 12 open rows and the repair notice do not all fit above the
    // Completed group at 412x915, so the long move uses the grip's step
    // actions. Each step sends the same ReorderEvent a drop does.
    const grip = page.getByRole("slider", { name: `reorder ${undated.first}` });
    await grip.focus();

    for (let place = 2; place <= 12; place += 1) {
      await page.keyboard.press("ArrowDown");
      await expect(grip).toHaveAttribute("aria-valuenow", String(place));
    }
    await expectAbove(row(livePage(page), "Water the plants"), row(livePage(page), undated.first));
    await expect.poll(() => writtenOrder(page, undated.firstPath)).toBe(12);

    for (let place = 11; place >= 1; place -= 1) {
      await page.keyboard.press("ArrowUp");
      await expect(grip).toHaveAttribute("aria-valuenow", String(place));
    }
    await expectAbove(row(livePage(page), undated.first), row(livePage(page), tomorrow.task));
    await expect.poll(() => writtenOrder(page, undated.firstPath)).toBe(1);
  });
});

test.describe("the row body and the pager", () => {
  for (const input of inputs) {
    test(`a hold on a row body lifts nothing and the sideways drag pages, ${input}`, async ({
      page,
    }) => {
      await openMyOrder(page);
      const start = await pointOn(page, row(livePage(page), undated.second));
      const pointer = await press(page, input, row(livePage(page), undated.second), {
        holdMs: 400,
      });
      await pointer.moveTo({ x: start.x - dragPx.turn, y: start.y });
      await expect(
        page.getByTestId("drag-ghost"),
        "the row body started no drag",
      ).toHaveCount(0);
      await pointer.up();
      await expect(
        listTab(livePage(page), "Errands"),
        "the row's sideways drag turned the page",
      ).toHaveAttribute("aria-selected", "true", { timeout: 3000 });
    });

    test(`a swipe that starts on a resting row opens no editor, ${input}`, async ({
      page,
    }) => {
      await openDueMain(page);
      const box = await row(livePage(page), supplements).boundingBox();
      if (box == null) {
        throw new Error("the row has no box");
      }
      const width = page.viewportSize()?.width ?? 412;
      await press(page, input, row(livePage(page), supplements), {
        holdMs: 0,
        paused: true,
      }).then(async (pointer) => {
        await pointer.moveTo({ x: width / 2 - 120, y: box.y + box.height / 2 });
        await pointer.up();
        await page.clock.resume();
      });

      await expect(
        listTab(livePage(page), "Errands"),
        "the resting row still pages",
      ).toHaveAttribute("aria-selected", "true", { timeout: 3000 });
      await expect(page).toHaveURL("/");
    });
  }
});

test.describe("the tick hold", () => {
  test("two ticks 100 ms apart never move the third row", async ({
    page,
    reducedMotion,
  }) => {
    test.skip(reducedMotion === "reduce", "a reduced-motion tick regroups at once");
    await openDueMain(page);
    await row(livePage(page), apples).scrollIntoViewIfNeeded();

    await page.evaluate(() => {
      const seen = window as unknown as {
        samples: { second: number; third: number }[];
        stop: () => void;
      };
      seen.samples = [];
      let live = true;
      seen.stop = () => {
        live = false;
      };
      const header = [...document.querySelectorAll("div")].find((element) =>
        /^No date\s+\d+$/.test(element.textContent ?? ""),
      );
      const loop = () => {
        const second = document.querySelector(
          '[data-testid="task-row:Supplements"]',
        );
        const third = document.querySelector(
          '[data-testid="task-row:Dentist appointment"]',
        );
        const below = header?.getBoundingClientRect().top ?? 0;
        if (
          second != null &&
          third != null &&
          second.getBoundingClientRect().top < below &&
          third.getBoundingClientRect().top < below
        ) {
          seen.samples.push({
            second: second.getBoundingClientRect().top,
            third: third.getBoundingClientRect().top,
          });
        }
        if (live) {
          requestAnimationFrame(loop);
        }
      };
      requestAnimationFrame(loop);
    });

    await pauseClock(page);
    await tickButton(page, apples).click();
    await page.clock.runFor(100);
    await tickButton(page, supplements).click();
    await page.clock.runFor(350);
    await page.clock.resume();

    const samples = await page.evaluate(() => {
      const seen = window as unknown as {
        samples: { second: number; third: number }[];
        stop: () => void;
      };
      seen.stop();
      return seen.samples;
    });
    expect(samples.length).toBeGreaterThan(5);
    expect(
      samples.every((sample) => sample.third >= sample.second),
      "the third row rose above the second",
    ).toBe(true);
  });

  test("a tick sits in its group at 200 ms and in Completed at 600 ms", async ({
    page,
    reducedMotion,
  }) => {
    test.skip(reducedMotion === "reduce", "a reduced-motion tick regroups at once");
    await openDueMain(page);
    await openCompleted(page);
    await pauseClock(page);
    await tickButton(page, supplements).click();
    await page.clock.runFor(200);
    await expectAbove(row(livePage(page), supplements), sectionHeader(livePage(page), sections.undated));
    await page.clock.runFor(400);
    await expectAbove(sectionHeader(livePage(page), sections.completed), row(livePage(page), supplements));
    await page.clock.resume();
  });
});

test.describe("a tick after a drop", () => {
  for (const input of inputs) {
    test(`the tick lands 100 ms after a drop, ${input}`, async ({ page }) => {
      await openMyOrder(page);
      await holdDrag(
        page,
        page.getByTestId(`reorder-grip:${undated.second}`),
        row(livePage(page), undated.first),
        { at: "upper", holdMs: 0 },
      );
      await page.waitForTimeout(100);
      await tickButton(page, apples).click();

      // The row folds away, so the note is the proof that the press ran.
      await expect
        .poll(() =>
          noteText(page, "Tasks/Groceries milk, eggs, oats.md"),
        )
        .toContain("completed: 2026-10-26T");
    });
  }
});

test.describe("leaving a held row", () => {
  test("no error and no row hangs lifted", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    await openMyOrder(page);
    const point = await pointOn(
      page,
      page.getByTestId(`reorder-grip:${undated.second}`),
    );

    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.waitForTimeout(100);
    // A tap begins with a pointer down. The drag's one-shot click guard
    // disarms on it, as it does for a real second finger.
    const tap = (name: string) => {
      // The bottom bar draws icons only, so a tab is named by its
      // accessible label, not by its text.
      const tab = [...document.querySelectorAll('[role="tab"]')].find(
        (element) => element.getAttribute("aria-label") === name,
      ) as HTMLElement | undefined;
      tab?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      tab?.click();
    };
    await page.evaluate(tap, "Planner");
    await page.mouse.move(10, 10, { steps: 2 });
    await page.mouse.up();
    await expect(page).toHaveURL("/planner");

    await page.evaluate(tap, "Lists");
    await expect(row(livePage(page), undated.second)).toBeVisible();
    await page.waitForTimeout(500);

    expect(errors).toEqual([]);
    await expectResting(page);
  });
});

test("the capture entrance never replays within the freshness window", async ({
  page,
}) => {
  await openDueMain(page);
  await capture(page, captured, captured);
  const landed = row(livePage(page), captured);

  // A tick regroups the row under a completed key. The copy that mounts
  // there must show at full opacity on its first frame.
  await openCompleted(page);
  await watchRow(page, captured);
  await tickButton(page, captured).click();
  await expectBefore(
    sectionHeader(livePage(page), sections.completed),
    row(livePage(page), captured),
  );
  await page.waitForTimeout(80);
  const tickedFrames = await stopWatch(page);
  const tickedRest = await restingOpacity(page, captured);
  if (tickedFrames.length > 0) {
    expect(Math.min(...tickedFrames)).toBeGreaterThanOrEqual(tickedRest - 0.01);
  }

  await watchRow(page, captured);
  await row(livePage(page), captured)
    .getByRole("checkbox")
    .click();
  await expectBefore(sectionHeader(livePage(page), sections.undated), row(livePage(page), captured));
  await page.waitForTimeout(80);
  const untickedFrames = await stopWatch(page);
  const untickedRest = await restingOpacity(page, captured);
  if (untickedFrames.length > 0) {
    expect(Math.min(...untickedFrames)).toBeGreaterThanOrEqual(untickedRest - 0.01);
  }

  // My order: the drag's own copy is a still preview, so no task row
  // mounts during it. The row then pages away and back.
  await page.getByRole("button", { name: "sort list" }).click();
  await page.getByRole("radio", { name: "My order Drag rows to sort" }).click();
  await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));
  await row(livePage(page), captured).scrollIntoViewIfNeeded();
  const previous = await page.evaluate((name) => {
    const rows = [
      ...document.querySelectorAll('[data-testid^="task-row:"]'),
    ];
    const at = rows.findIndex(
      (element) => element.getAttribute("data-testid") === `task-row:${name}`,
    );
    const before = rows[at - 1]?.getAttribute("data-testid") ?? "";
    return before.slice("task-row:".length);
  }, captured);
  expect(previous, "the captured row has a neighbour above it").not.toBe("");
  const rows = await page.getByTestId(/^task-row:/).count();
  const target = await pointOn(page, row(livePage(page), previous), "center");
  const pointer = await press(
    page,
    "mouse",
    page.getByTestId(`reorder-grip:${captured}`),
    { holdMs: 0 },
  );
  await pointer.moveTo(target);
  await expect(page.getByTestId("drag-ghost")).toBeVisible();
  expect(await page.getByTestId(/^task-row:/).count()).toBe(rows);
  await pointer.up();
  await expectAbove(row(livePage(page), captured), row(livePage(page), previous));
  await expectResting(page);

  await watchRow(page, captured);
  await listTab(livePage(page), "Errands").click();
  await expect(listTab(livePage(page), "Errands")).toHaveAttribute("aria-selected", "true");
  await listTab(livePage(page), "Main").click();
  await expect(landed).toBeVisible();
  await page.waitForTimeout(80);
  const backFrames = await stopWatch(page);
  expect(backFrames.length, "the tab return remounts the row").toBeGreaterThan(0);
  expect(Math.min(...backFrames)).toBeGreaterThanOrEqual(
    (await restingOpacity(page, captured)) - 0.01,
  );
});

test("a reduced-motion drag lands at once, a tick regroups at once, a capture rests", async ({
  page,
  reducedMotion,
}) => {
  test.skip(
    reducedMotion !== "reduce",
    "the motion project checks the slide instead",
  );
  await openMyOrder(page);
  await row(livePage(page), undated.second).scrollIntoViewIfNeeded();
  const first = await row(livePage(page), undated.first).boundingBox();
  if (first == null) {
    throw new Error("the first row has no box");
  }
  const point = {
    x: first.x + first.width / 2,
    y: first.y + first.height / 2,
  };
  const pointer = await press(
    page,
    "mouse",
    page.getByTestId(`reorder-grip:${undated.second}`),
    { holdMs: 0 },
  );
  await pointer.moveTo(point);
  await expect
    .poll(() => offsetOf(page, undated.second))
    .toBeLessThan(-Math.max(1, first.height / 2));
  await pointer.up();
  await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
  await expectResting(page);

  await openDueMain(page);
  await openCompleted(page);
  await tickButton(page, supplements).click();
  await expectAbove(
    sectionHeader(livePage(page), sections.completed),
    row(livePage(page), supplements),
  );

  await capture(page, captured, captured);
  const opacity = await row(livePage(page), captured).evaluate((element) => {
    let value = 1;
    let node: HTMLElement | null = element as HTMLElement;
    while (node != null && node !== document.body) {
      value = Math.min(value, Number(getComputedStyle(node).opacity));
      node = node.parentElement as HTMLElement | null;
    }
    return value;
  });
  expect(opacity, "the capture rests at full opacity").toBe(1);
});
