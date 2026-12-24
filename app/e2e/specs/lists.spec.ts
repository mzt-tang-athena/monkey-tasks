import { expect, test } from "../fixtures";
import { sections, supplements, tabs, undated, warnedWeight } from "../data";
import { holdDrag, swipe, touchSwipe } from "../gestures";
import {
  completedToggle,
  expectAbove,
  listTab,
  livePage,
  openCompleted,
  openMain,
  press,
  row,
  sectionHeader,
  useDueOrder,
} from "../locators";
import { noteText, putNote, returnToTab } from "../vault";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await openMain(page);
  await expect(row(livePage(page), undated.second)).toBeVisible();
});

test.describe("tab swipe", () => {
  // The page turns on a date section, so the list reads in Due date as
  // an existing phone has it saved.
  test.beforeEach(async ({ page }) => {
    await useDueOrder(page);
  });

  test("a swipe left turns to the next list", async ({ page }) => {
    await expect(listTab(livePage(page), tabs.main)).toHaveAttribute("aria-selected", "true");

    await swipe(page, sectionHeader(livePage(page), sections.today), "left");

    await expect(listTab(livePage(page), tabs.next)).toHaveAttribute("aria-selected", "true");
    await expect(listTab(livePage(page), tabs.main)).toHaveAttribute("aria-selected", "false");
  });

  test("a short swipe keeps the list", async ({ page }) => {
    await swipe(page, sectionHeader(livePage(page), sections.today), "left", "short");

    // The page springs back. Give it the time a slide would take, then
    // check that nothing turned.
    await page.waitForTimeout(500);
    await expect(listTab(livePage(page), tabs.main)).toHaveAttribute("aria-selected", "true");
    await expect(listTab(livePage(page), tabs.next)).toHaveAttribute("aria-selected", "false");
  });

  test("a swipe that starts on a row does not open the editor", async ({
    page,
  }) => {
    // B1: a mouse swipe that starts on a row ends with a click on that
    // row. The press guard arms when the swipe passes its slop and
    // blocks that click.
    await swipe(page, row(livePage(page), supplements), "left");

    await expect(
      listTab(livePage(page), tabs.next),
      "the swipe turns the page, and the row's editor stays closed",
    ).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL("/");
  });

  test("a plain tap on a row still opens the editor", async ({ page }) => {
    await press(page, row(livePage(page), undated.second).getByRole("button", { name: undated.second }));

    // The editor is a sheet over the list, so the page stays put.
    await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
    await expect(page).toHaveURL("/");
  });
});

test.describe("tab swipe on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await useDueOrder(page);
  });

  test("a touch swipe turns the page", async ({ page }) => {
    // B2: the pager sets `touch-action: pan-y`, so the browser leaves
    // the horizontal pan to the surface.
    await touchSwipe(page, sectionHeader(livePage(page), sections.today), "left");

    await expect(listTab(livePage(page), tabs.next)).toHaveAttribute("aria-selected", "true", {
      timeout: 2000,
    });
  });
});

test.describe("row names and states", () => {
  test("each row circle is a checkbox named by its task", async ({ page }) => {
    const tick = row(livePage(page), undated.second).getByRole("checkbox", {
      name: undated.second,
    });
    await expect(tick).toHaveAttribute("aria-checked", "false");

    // Keep the group open, so the ticked row stays on the page.
    await openCompleted(page);
    await press(page, tick);

    await expect(
      row(livePage(page), undated.second).getByRole("checkbox", { name: undated.second }),
    ).toHaveAttribute("aria-checked", "true");
  });

  test("a row body is named by its task and its meta", async ({ page }) => {
    await expect(
      row(livePage(page), supplements).getByRole("button", {
        name: `${supplements}, 7:00 PM`,
      }),
    ).toBeVisible();
  });
});

test.describe("My order", () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole("button", { name: "sort list" }).click();
    await page.getByRole("radio", { name: "My order Drag rows to sort" }).click();
    await expectAbove(row(livePage(page), undated.first), row(livePage(page), undated.second));
  });

  test("the sort sheet marks the order in use", async ({ page }) => {
    await page.getByRole("button", { name: "sort list" }).click();

    await expect(
      page.getByRole("radio", { name: "My order Drag rows to sort" }),
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("radio", { name: "Due date Soonest first" }),
    ).toHaveAttribute("aria-checked", "false");
  });

  test("each grip is a slider named by its task at its place", async ({ page }) => {
    // B4: the grip rendered six dots with no name.
    const grip = page.getByTestId(`reorder-grip:${undated.second}`);

    await expect(grip).toHaveRole("slider");
    await expect(grip).toHaveAccessibleName(`reorder ${undated.second}`);
    await expect(
      page.getByRole("slider", { name: `reorder ${undated.second}` }),
    ).toBeVisible();
    await expect(grip).toHaveAttribute("aria-valuenow", "2");
    // The arrows step it, so it is a tab stop on the web.
    await expect(grip).toHaveAttribute("tabindex", "0");
    // The grip is the only non-drag path; the row's actions menu is gone.
    await expect(
      page.getByRole("button", { name: `actions for ${undated.second}` }),
    ).toHaveCount(0);
  });

  test("a grip drag moves the row and keeps its place", async ({ page }) => {
    await holdDrag(
      page,
      page.getByTestId(`reorder-grip:${undated.second}`),
      row(livePage(page), undated.first),
      { at: "upper", holdMs: 0 },
    );

    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));

    // The order is written, not only drawn: it survives a tab round
    // trip.
    await listTab(livePage(page), tabs.next).click();
    await expect(listTab(livePage(page), tabs.next)).toHaveAttribute("aria-selected", "true");
    await listTab(livePage(page), tabs.main).click();
    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
  });

  test("the grip lifts a row without a hold", async ({ page }) => {
    await holdDrag(
      page,
      page.getByTestId(`reorder-grip:${undated.second}`),
      row(livePage(page), undated.first),
      { at: "upper", holdMs: 0 },
    );

    await expectAbove(row(livePage(page), undated.second), row(livePage(page), undated.first));
  });
});

test.describe("the sort control", () => {
  test("the glyph clears the band and fills without moving it", async ({
    page,
  }) => {
    const band = page.getByTestId("lists-toolbar");
    const sort = page.getByRole("button", { name: "sort list" });

    const bandAtRest = await band.boundingBox();
    const glyphAtRest = await page.getByTestId("icon:sort").boundingBox();
    const sortAtRest = await sort.boundingBox();
    if (bandAtRest == null || glyphAtRest == null || sortAtRest == null) {
      throw new Error("the band, the glyph or the sort button has no box");
    }
    // Bug 1: the selected ground ran to the band's bottom edge.
    expect(
      glyphAtRest.y + glyphAtRest.height,
      "the glyph clears the band's edge",
    ).toBeLessThanOrEqual(bandAtRest.y + bandAtRest.height - 4);

    await press(page, sort);

    await expect(page.getByTestId("icon:sort:fill")).toBeVisible();
    await expect(sort).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("menu")).toHaveCount(0);
    await expect(page.getByTestId("icon:sort")).toBeVisible();

    const bandAfter = await band.boundingBox();
    const sortAfter = await sort.boundingBox();
    expect(bandAfter?.height).toBe(bandAtRest.height);
    expect(sortAtRest.width).toBe(44);
    expect(sortAtRest.height).toBe(44);
    expect(sortAfter?.width).toBe(sortAtRest.width);
    expect(sortAfter?.height).toBe(sortAtRest.height);
  });
});

test.describe("the tab strip", () => {
  test("a clipped tab name has a fade over its edge", async ({ page }) => {
    // A fresh page leads with Today, at the strip's own start.
    await page.goto("/");
    // The strip first draws Today and Main, then the list notes arrive.
    // Measure it once they are in, or the wheel finds nothing to scroll.
    await expect(listTab(livePage(page), tabs.focus)).toBeAttached();
    // At 412 wide the strip holds more tabs than fit, so the last one
    // shows cut ("Fo"). A fade tells the user that more waits there.
    await expect(page.getByTestId("tab-fade-end")).toBeVisible();
    await expect(page.getByTestId("tab-fade-start")).toHaveCount(0);

    const strip = await page.getByRole("tablist", { name: "Lists" }).boundingBox();
    if (strip == null) {
      throw new Error("the tab strip has no box");
    }
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height / 2);
    await page.mouse.wheel(1200, 0);

    await expect(page.getByTestId("tab-fade-end")).toHaveCount(0);
    await expect(page.getByTestId("tab-fade-start")).toBeVisible();
  });

  test("no tab name shows cut at either edge", async ({ page }) => {
    await page.goto("/");
    await expect(listTab(livePage(page), tabs.focus)).toBeAttached();
    const strip = page.getByRole("tablist", { name: "Lists" });
    const names = await strip.getByRole("tab").allInnerTexts();

    // Every tab in turn, so the strip rests at the start, in the middle
    // and clamped at the end.
    for (const picked of names) {
      await listTab(livePage(page), picked).click();
      await expect(listTab(livePage(page), picked)).toHaveAttribute("aria-selected", "true");
      let last = Number.NaN;
      await expect
        .poll(async () => {
          const now = await strip.evaluate((node) => node.scrollLeft);
          const still = now === last;
          last = now;
          return still;
        })
        .toBe(true);

      const fadeBox = async (id: string) =>
        (await page.getByTestId(id).count()) === 0
          ? null
          : await page.getByTestId(id).boundingBox();
      // React Native Web sends the last scroll position 100 ms after
      // the scroll stops, and the fade follows it.
      await expect
        .poll(async () => {
          const start = await fadeBox("tab-fade-start");
          const end = await fadeBox("tab-fade-end");
          const cut: string[] = [];
          for (const name of names) {
            const box = await listTab(livePage(page), name)
              .getByText(name, { exact: true })
              .boundingBox();
            if (box == null) {
              throw new Error(`the ${name} tab has no box`);
            }
            const right = box.x + box.width;
            const edges = [
              start == null ? null : start.x + start.width,
              end == null ? null : end.x,
            ];
            if (edges.some((edge) => edge != null && box.x < edge - 0.5 && right > edge + 0.5)) {
              cut.push(name);
            }
          }
          return cut;
        }, { message: `a name is cut by a fade with ${picked} selected` })
        .toEqual([]);
    }
  });

  test("the start fade leaves the selected tab's name clear", async ({ page }) => {
    await listTab(livePage(page), tabs.next).click();
    await expect(listTab(livePage(page), tabs.next)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("tab-fade-start")).toBeVisible();

    const name = listTab(livePage(page), tabs.next).getByText(tabs.next, { exact: true });
    const left = async () => (await name.boundingBox())?.x ?? Number.NaN;
    // The strip scrolls the tab in with an animation. Wait until it rests.
    let last = Number.NaN;
    await expect
      .poll(async () => {
        const now = await left();
        const still = now === last;
        last = now;
        return still;
      })
      .toBe(true);

    // React Native Web sends the last scroll position 100 ms after the
    // scroll stops, and the fade follows it.
    await expect
      .poll(async () => {
        const fade = await page.getByTestId("tab-fade-start").boundingBox();
        if (fade == null) {
          throw new Error("the start fade has no box");
        }
        return fade.x + fade.width <= (await left());
      })
      .toBe(true);
  });
});

test.describe("list menu", () => {
  test("a tap on a row, with the menu open, closes the menu and opens no editor", async ({
    page,
  }) => {
    // Bug 1: the backdrop sat under the list body, so the tap reached
    // the row. The mouse clicks by position, because a click through
    // the locator waits for a row that the backdrop covers.
    await page.getByRole("button", { name: "list menu" }).click();
    await expect(page.getByText("Diagnostics")).toBeVisible();

    // Supplements sits high on the page, so the click lands on screen.
    const box = await row(livePage(page), supplements).boundingBox();
    if (box == null) {
      throw new Error("the row has no box");
    }
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

    await expect(page.getByText("Diagnostics")).toBeHidden();
    await expect(page).toHaveURL("/");
  });

  test("the overflow menu holds what works and leaves out what does not", async ({
    page,
  }) => {
    // Bug 2: three items closed the menu and did nothing. Rename list
    // and Delete list still wait on ticket 0065. The clear is built.
    await page.getByRole("button", { name: "list menu" }).click();

    await expect(
      page.getByRole("menuitem", { name: "Diagnostics" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Delete all completed tasks" }),
    ).toBeVisible();
    await expect(page.getByText("Rename list")).toHaveCount(0);
    await expect(page.getByText("Delete list")).toHaveCount(0);
  });
});

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the top chrome is one band from edge to edge", async ({ page }) => {
    // Bug 3: the tab bar capped its surface at the reading measure, and
    // the status strip spanned the window, so the chrome read as an L.
    const tab = await listTab(livePage(page), tabs.main).boundingBox();
    if (tab == null) {
      throw new Error("the Main tab has no box");
    }

    const paint = await page.evaluate((y) => {
      const at = (x: number) => {
        let node = document.elementFromPoint(x, y);
        while (node != null) {
          const color = getComputedStyle(node).backgroundColor;
          if (color !== "rgba(0, 0, 0, 0)") {
            return color;
          }
          node = node.parentElement;
        }
        return "none";
      };
      return {
        left: at(2),
        middle: at(window.innerWidth / 2),
        right: at(window.innerWidth - 3),
      };
    }, tab.y + tab.height / 2);

    expect(paint.left).toBe(paint.middle);
    expect(paint.right).toBe(paint.middle);
  });
});

test.describe("a note that needs repair", () => {
  test.beforeEach(async ({ page }) => {
    await putNote(
      page,
      "Tasks/Broken note.md",
      '---\nkind: "[[tasks]]"\n---\n\nNo created date.\n',
    );
    await returnToTab(page);
    // The neighbouring page's peek draws the same notice, so read the
    // live one.
    await expect(
      page.getByTestId("pager-live").getByText("Needs repair"),
    ).toBeVisible();
  });

  test("the notice scrolls with the list", async ({ page }) => {
    // Bug 7: the notice sat fixed above the list, 168 points tall, and
    // cards slid under its edge. It is the list's header now.
    await page.setViewportSize({ width: 412, height: 560 });
    // The re-read fills the rows in stages, and a wheel into a page that
    // is still short scrolls nothing. Wait for the whole list.
    await expect(completedToggle(page)).toBeVisible();
    const notice = page.getByTestId("pager-live").getByText("Needs repair");
    const before = (await notice.boundingBox())?.y ?? Number.NaN;

    await page.mouse.move(206, 450);
    await page.mouse.wheel(0, 150);

    await expect
      .poll(async () => (await notice.boundingBox())?.y ?? Number.NaN)
      .toBeLessThan(before - 50);
  });

  test("the notice names the file and its error", async ({ page }) => {
    await expect(
      page.getByTestId("pager-live").getByText("Broken note.md"),
    ).toBeVisible();
  });
});

test.describe("a note whose alert weight is a typo", () => {
  test("keeps its row and names the warning", async ({ page }) => {
    await expect(
      page.getByTestId("pager-live").getByText(warnedWeight.warning),
    ).toBeVisible();

    await press(page, listTab(livePage(page), tabs.focus));
    await expect(listTab(livePage(page), tabs.focus)).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(row(livePage(page), warnedWeight.name)).toBeVisible();
    expect(await noteText(page, warnedWeight.path)).toContain(
      "alert weight: loud",
    );
  });
});
