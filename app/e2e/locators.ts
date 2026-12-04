import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Shared ways to find things on screen. Specs pass names from
 * `data.ts`; nothing here knows a sample task.
 */

/** A task row by its name: `testID="task-row:<name>"`. */
export function row(page: Page, name: string): Locator {
  return page.getByTestId(`task-row:${name}`);
}

/** A list section header. The header reads its title, two spaces and
    its count, for example "Today  3". */
export function sectionHeader(page: Page, title: string): Locator {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByText(new RegExp(`^${escaped}\\s+\\d+$`));
}

/** A list tab by its name. */
export function listTab(page: Page, name: string): Locator {
  return page.getByRole("tab", { name, exact: true });
}

/** The live page's offset from its pager, in px. The track moves through
    page space now, so it stands at `-page * width` at rest. The live
    page carries its own share of that offset, and the sum is 0. */
async function liveOffset(page: Page): Promise<number> {
  const host = await page.getByTestId("list-pager").boundingBox();
  const live = await page.getByTestId("list-pager").getByTestId("pager-live").boundingBox();
  if (host == null || live == null) {
    throw new Error("the pager or its live page has no box");
  }
  return Math.round(live.x - host.x);
}

/**
 * Open the Lists screen on Main. A fresh start lands on Today now, so a
 * spec about Main's rows asks for Main first (ADR 20261125-today-list).
 *
 * The tab's commit sets the track's plain offset at once and the
 * animated transform lands a render later, so a press on a row in
 * between lands on a page a frame over. This waits for the two to agree,
 * as the pager's own rest reads do (ticket 20261126-pager-specs-flake-on-ci).
 */
export async function openMain(page: Page): Promise<void> {
  await expect(page.getByTestId("lists-toolbar")).toBeVisible();
  await press(page, listTab(page, "Main"));
  await expect(listTab(page, "Main")).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => liveOffset(page), {
      message: "the live page rests at the pager's origin",
    })
    .toBe(0);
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
  return page.getByRole("button", { name: /^Completed \d+ tasks?$/ });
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
