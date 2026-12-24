import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Shared ways to find things on screen. Specs pass names from
 * `data.ts`; nothing here knows a sample task.
 */

const liveBrand: unique symbol = Symbol("live");

/**
 * Finders that skip the pager's previews. A swipe mounts a picture of
 * the next page, with its own headings, so a page-wide query can find
 * two copies of one name. Row, header and tab helpers take this, never
 * a `Page`, so a spec cannot query past the live copy by mistake.
 */
export type LivePage = {
  readonly [liveBrand]: true;
  getByText(...args: Parameters<Page["getByText"]>): Locator;
  getByTestId(...args: Parameters<Page["getByTestId"]>): Locator;
  getByRole(...args: Parameters<Page["getByRole"]>): Locator;
};

const outsidePreview = ':not([data-testid^="preview:"] *)';

export function livePage(page: Page): LivePage {
  const outside = page.locator(outsidePreview);
  return {
    [liveBrand]: true,
    getByText: (...args) => page.getByText(...args).and(outside),
    getByTestId: (...args) => page.getByTestId(...args).and(outside),
    getByRole: (...args) => page.getByRole(...args).and(outside),
  };
}

/** A task row by its name: `testID="task-row:<name>"`. */
export function row(live: LivePage, name: string): Locator {
  return live.getByTestId(`task-row:${name}`);
}

/** A list section header. The header reads its title, two spaces and
    its count, for example "Today  3". */
export function sectionHeader(live: LivePage, title: string): Locator {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return live.getByText(new RegExp(`^${escaped}\\s+\\d+$`));
}

/** A list tab by its name. */
export function listTab(live: LivePage, name: string): Locator {
  return live.getByRole("tab", { name, exact: true });
}

/**
 * Open the Lists screen on Main, with the list pager at rest. A fresh
 * start lands on Today now, so a spec about Main's rows asks for Main
 * first (ADR 20261125-today-list). The tab press moves the pager, so
 * this returns once it rests on Main.
 */
export async function openMain(page: Page): Promise<void> {
  await expect(page.getByTestId("lists-toolbar")).toBeVisible();
  await press(page, listTab(livePage(page), "Main"));
  await expect(listTab(livePage(page), "Main")).toHaveAttribute("aria-selected", "true");
  await expectPagerAtRest(page, "list-pager");
}

export async function expectPagerAtRest(page: Page, testID: string): Promise<void> {
  await expect(page.getByTestId(testID).getByTestId(/^preview:/)).toHaveCount(0);
}

/** The bar's Add button, whatever the tab calls it. A tab that left
    stays mounted under an `aria-hidden` screen, so a role query finds
    the live one. */
export function addButton(page: Page): Locator {
  return page.getByRole("button", { name: /^add (task|entry|note)$/ });
}

/**
 * Put the list in Due date. A fresh install opens in My order now, so a
 * spec that reads a date section or a due order asks for it first, as
 * an existing phone already has it saved.
 */
export async function useDueOrder(page: Page): Promise<void> {
  await expect(page.getByTestId("lists-toolbar")).toBeVisible();
  await press(page, page.getByRole("button", { name: "sort list" }));
  const menu = page.getByRole("radiogroup", { name: "Sort list" });
  await press(
    page,
    menu.getByRole("radio", { name: "Due date Soonest first", exact: true }),
  );
  await expect(menu).toHaveCount(0);
}

/** The Completed group's disclosure, by the name its count gives it. */
export function completedToggle(page: Page): Locator {
  return livePage(page).getByRole("button", { name: /^Completed \d+ tasks?$/ });
}

/** Show the Completed rows when they are folded. */
export async function openCompleted(page: Page) {
  const toggle = completedToggle(page);
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") {
    await press(page, toggle);
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/** Fold the Completed rows again. */
export async function closeCompleted(page: Page) {
  const toggle = completedToggle(page);
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "true") {
    await press(page, toggle);
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
}

/** The top edge of an element, in page order. */
async function topOf(target: Locator): Promise<number> {
  const box = await target.boundingBox();
  return box == null ? Number.NaN : box.y;
}

/** `upper` sits above `lower` on screen. It waits for the layout to
    settle, so a row that is still moving gets time to land. */
export async function expectAbove(upper: Locator, lower: Locator) {
  await expect
    .poll(async () => (await topOf(upper)) < (await topOf(lower)))
    .toBe(true);
}

/** The row sits in the section under `header`, and above `next` when
    the section has one after it. */
export async function expectInSection(
  target: Locator,
  header: Locator,
  next?: Locator,
) {
  await expectAbove(header, target);
  if (next != null) {
    await expectAbove(target, next);
  }
}

/**
 * `first` comes before `second` in the document. A grouped row's place
 * is its section's order, not the pixels it happens to carry while the
 * list scrolls.
 */
export async function expectBefore(first: Locator, second: Locator) {
  await expect
    .poll(async () => {
      const one = await first.elementHandle();
      const two = await second.elementHandle();
      if (one == null || two == null) {
        return false;
      }
      return one.evaluate(
        (element, other) =>
          (element.compareDocumentPosition(other) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
          0,
        two,
      );
    })
    .toBe(true);
}

/**
 * Press an element. Playwright scrolls it into view and waits for it to
 * hold still. React Native's press takes the browser's click, so it
 * needs no layout report and no frame wait (ADR 0046).
 */
export async function press(page: Page, target: Locator) {
  await target.click();
}

/**
 * Press Tab until the control holds focus. A browser holds focus on one
 * control, so a keyboard walk is the only way to see a real focus ring,
 * and it keeps the input modality the browser reports.
 */
export async function tabTo(page: Page, target: Locator, limit = 40) {
  for (let step = 0; step < limit; step++) {
    await page.keyboard.press("Tab");
    if (
      await target.evaluate((element) => element === document.activeElement)
    ) {
      return;
    }
  }
  throw new Error("the tab walk never reached the control");
}
