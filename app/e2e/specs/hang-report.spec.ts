import { expect, pauseClock, test } from "../fixtures";
import { formatHangReport, readHangReport } from "../hang-report";
import { openMain } from "../locators";

/**
 * Ticket 20261126-pager-setup-hang: a test that times out reads the
 * page's threads, so the next stall names the part that stopped. These
 * check each reading against a page whose state is known.
 */

test("a page at rest answers, draws and runs its timers", async ({ page, browser }) => {
  await page.goto("/");
  await openMain(page);

  const report = await readHangReport(page, browser);

  expect(report.mainThread).toBe("answers");
  expect(report.frames).toBe("drawing");
  expect(report.pageTimers).toBe("fire");
  expect(report.cpu.some(({ type }) => type === "renderer")).toBe(true);
  expect(formatHangReport(report).length).toBeLessThan(300);
});

test("a stopped test clock reads as stuck timers on a live page", async ({ page, browser }) => {
  await page.goto("/");
  await openMain(page);
  await pauseClock(page);

  const report = await readHangReport(page, browser);

  expect(report.mainThread).toBe("answers");
  expect(report.frames).toBe("drawing");
  expect(report.pageTimers).toBe("stuck");
});

test("a script that never yields reads as a silent main thread on a busy core", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await openMain(page);
  await page.evaluate(() => {
    setTimeout(() => {
      while (performance.now() < Number.POSITIVE_INFINITY);
    }, 0);
  });
  await expect
    .poll(async () => (await readHangReport(page, browser)).mainThread, { timeout: 20_000 })
    .toBe("silent");

  const report = await readHangReport(page, browser);

  expect(report.mainThread).toBe("silent");
  expect(report.frames).toBe("unread");
  expect(
    Math.max(...report.cpu.filter(({ type }) => type === "renderer").map(({ msPerSecond }) => msPerSecond)),
  ).toBeGreaterThan(250);
});
