import type { Browser, CDPSession, Page } from "@playwright/test";

/**
 * What a stalled page still does, read when a test times out (ticket
 * 20261126-pager-setup-hang). A click that never returns leaves a trace
 * with no event after it, and the trace cannot say which part of the
 * browser stopped. Each field names one part.
 *
 * - `mainThread`: the renderer's main thread answers a protocol call.
 *   Silent means a script spins or the thread blocks.
 * - `frames`: a native animation frame comes. The page's own
 *   `requestAnimationFrame` runs on the test clock, so this reads it
 *   in an isolated world, where the clock is not installed. A mouse
 *   move waits for a frame, so a click needs frames.
 * - `pageTimers`: a timer on the test clock fires.
 * - `cpu`: each browser process's CPU time per second of the read. A
 *   silent main thread that burns a whole core is a script loop; one
 *   that burns none is blocked.
 */
export type HangReport = {
  mainThread: "answers" | "silent";
  frames: "drawing" | "stopped" | "unread";
  pageTimers: "fire" | "stuck" | "unread";
  cpu: { type: string; pid: number; msPerSecond: number }[];
};

/** How long one read waits for its answer. */
const answerMs = 2_000;

/** The shortest span the CPU times cover. */
const cpuSpanMs = 1_000;

type ProcessInfo = { type: string; id: number; cpuTime: number };

async function within<T>(promise: Promise<T>): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), answerMs);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function answered(promise: Promise<unknown>): Promise<boolean> {
  const result = await within(promise.then(() => true, () => false));
  return result === true;
}

async function processes(session: CDPSession): Promise<ProcessInfo[]> {
  const info = (await session.send("SystemInfo.getProcessInfo")) as {
    processInfo: ProcessInfo[];
  };
  return info.processInfo;
}

async function nativeFrames(session: CDPSession): Promise<HangReport["frames"]> {
  const tree = await within(
    session.send("Page.getFrameTree") as Promise<{
      frameTree: { frame: { id: string } };
    }>,
  );
  if (tree === "late") {
    return "unread";
  }
  const world = await within(
    session.send("Page.createIsolatedWorld", {
      frameId: tree.frameTree.frame.id,
      worldName: "hang-report",
    }) as Promise<{ executionContextId: number }>,
  );
  if (world === "late") {
    return "unread";
  }
  const drew = await answered(
    session.send("Runtime.evaluate", {
      contextId: world.executionContextId,
      expression:
        "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
      awaitPromise: true,
    }),
  );
  return drew ? "drawing" : "stopped";
}

/** Read the stalled page. Every read gives up after `answerMs`. */
export async function readHangReport(
  page: Page,
  browser: Browser,
): Promise<HangReport> {
  const host = await browser.newBrowserCDPSession();
  const started = Date.now();
  const before = await processes(host);
  const session = await within(page.context().newCDPSession(page));
  let report: Omit<HangReport, "cpu"> = {
    mainThread: "silent",
    frames: "unread",
    pageTimers: "unread",
  };
  if (session !== "late") {
    const alive = await answered(
      session.send("Runtime.evaluate", { expression: "0" }),
    );
    if (alive) {
      const frames = await nativeFrames(session).catch(() => "unread" as const);
      const fired = await answered(
        session.send("Runtime.evaluate", {
          expression: "new Promise((done) => setTimeout(done, 50))",
          awaitPromise: true,
        }),
      );
      report = {
        mainThread: "answers",
        frames,
        pageTimers: fired ? "fire" : "stuck",
      };
    }
  }
  const waited = Date.now() - started;
  if (waited < cpuSpanMs) {
    await new Promise((resolve) => setTimeout(resolve, cpuSpanMs - waited));
  }
  const after = await processes(host);
  const span = (Date.now() - started) / 1_000;
  await host.detach();
  const cpu = after.map((now) => {
    const then = before.find((info) => info.id === now.id)?.cpuTime ?? 0;
    return {
      type: now.type,
      pid: now.id,
      msPerSecond: Math.round(((now.cpuTime - then) * 1_000) / span),
    };
  });
  return { ...report, cpu };
}

/** One short line, so the CI log prints it under the failure. */
export function formatHangReport(report: HangReport): string {
  const cpu = report.cpu
    .map(({ type, msPerSecond }) => `${type.replace(/^.*\./, "")} ${msPerSecond}`)
    .join(", ");
  return [
    `main thread ${report.mainThread}`,
    `frames ${report.frames}`,
    `page timers ${report.pageTimers}`,
    `cpu ms/s: ${cpu}`,
  ].join("; ");
}
