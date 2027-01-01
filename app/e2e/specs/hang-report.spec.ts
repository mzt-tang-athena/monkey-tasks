import { expect, pauseClock, test } from "../fixtures";
import {
  compositorIn,
  formatHangReport,
  readHangReport,
  type TraceEvent,
} from "../hang-report";
import { openMain } from "../locators";

test("a page at rest answers, draws and runs its timers", async ({ page, browser }) => {
  await page.goto("/");
  await openMain(page);

  const report = await readHangReport(page, browser);

  expect(report.mainThread).toBe("answers");
  expect(report.nativeFrames).toBe("drawing");
  expect(report.testClockTimers).toBe("fire");
  expect(report.compositor).toBe("moves");
  expect(report.cpu.some(({ type }) => type === "renderer")).toBe(true);
  expect(formatHangReport(report).length).toBeLessThan(300);
});

function schedulerEvent(pid: number, pending: boolean, ready: boolean): TraceEvent {
  return {
    name: "SchedulerStateMachine",
    pid,
    args: {
      cc_scheduler_state: {
        state_machine: {
          minor_state: {
            has_pending_tree: pending,
            pending_tree_is_ready_for_activation: ready,
          },
        },
      },
    },
  };
}

test("one process whose next frame never gets its tiles reads as waiting for tiles", () => {
  const drawing = [schedulerEvent(1, true, false), schedulerEvent(1, false, false)];
  const stuck = [schedulerEvent(2, true, false), schedulerEvent(2, true, false)];

  expect(compositorIn([...drawing, ...stuck])).toBe("waits for tiles");
  expect(compositorIn([...drawing, schedulerEvent(2, true, true)])).toBe("moves");
  expect(compositorIn([])).toBe("silent");
});

test("a stopped test clock reads as stuck timers on a live page", async ({ page, browser }) => {
  await page.goto("/");
  await openMain(page);
  await pauseClock(page);

  const report = await readHangReport(page, browser);

  expect(report.mainThread).toBe("answers");
  expect(report.nativeFrames).toBe("drawing");
  expect(report.testClockTimers).toBe("stuck");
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
  expect(report.nativeFrames).toBe("unread");
  expect(
    Math.max(...report.cpu.filter(({ type }) => type === "renderer").map(({ msPerSecond }) => msPerSecond)),
  ).toBeGreaterThan(250);
});
