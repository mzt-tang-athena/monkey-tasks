import type { Browser, CDPSession, Page } from "@playwright/test";

/**
 * What a stalled page still does, read when a test times out (ticket
 * 20261126-pager-setup-hang). A click that never returns leaves a trace
 * with no event after it, and the trace cannot say which part of the
 * browser stopped. Each field names one part. A call that fails, as on
 * a closed page, reads `unread`. Only a call that never answers reads
 * as a stall.
 *
 * - `mainThread`: the renderer's main thread answers a protocol call.
 *   Silent means a script spins or the thread blocks.
 * - `frames`: a native animation frame comes. The page's own
 *   `requestAnimationFrame` runs on the test clock, so this reads it
 *   in an isolated world, where the clock is not installed. A mouse
 *   move waits for a frame, so a click needs frames.
 * - `pageTimers`: a timer on the test clock fires.
 * - `cpu`: each browser process's CPU time per second of the read. A
 *   silent main thread in a renderer that burns a whole core points to
 *   a script loop. One that burns none points to a blocked thread.
 */
export type HangReport = {
  mainThread: "answers" | "silent" | "unread";
  frames: "drawing" | "stopped" | "unread";
  pageTimers: "fire" | "stuck" | "unread";
  cpu: { type: string; pid: number; msPerSecond: number }[];
};

const answerMs = 2_000;

const cpuSpanMs = 1_000;

type ProcessInfo = { type: string; id: number; cpuTime: number };

type Outcome<T> = { kind: "answer"; value: T } | { kind: "late" } | { kind: "error" };

async function within<T>(promise: Promise<T>): Promise<Outcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Outcome<T>>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "late" }), answerMs);
  });
  try {
    return await Promise.race([
      promise.then(
        (value): Outcome<T> => ({ kind: "answer", value }),
        (): Outcome<T> => ({ kind: "error" }),
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function reading<A extends string, B extends string>(
  outcome: Outcome<unknown>,
  answer: A,
  late: B,
): A | B | "unread" {
  return outcome.kind === "answer" ? answer : outcome.kind === "late" ? late : "unread";
}

async function processes(session: CDPSession): Promise<ProcessInfo[] | null> {
  const info = await within(
    session.send("SystemInfo.getProcessInfo") as Promise<{ processInfo: ProcessInfo[] }>,
  );
  return info.kind === "answer" ? info.value.processInfo : null;
}

async function nativeFrames(session: CDPSession): Promise<HangReport["frames"]> {
  const tree = await within(
    session.send("Page.getFrameTree") as Promise<{
      frameTree: { frame: { id: string } };
    }>,
  );
  if (tree.kind !== "answer") {
    return "unread";
  }
  const world = await within(
    session.send("Page.createIsolatedWorld", {
      frameId: tree.value.frameTree.frame.id,
      worldName: "hang-report",
    }) as Promise<{ executionContextId: number }>,
  );
  if (world.kind !== "answer") {
    return "unread";
  }
  const drew = await within(
    session.send("Runtime.evaluate", {
      contextId: world.value.executionContextId,
      expression:
        "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
      awaitPromise: true,
    }),
  );
  return reading(drew, "drawing", "stopped");
}

async function readPage(page: Page): Promise<Omit<HangReport, "cpu">> {
  const unread = { mainThread: "unread", frames: "unread", pageTimers: "unread" } as const;
  const attach = page.context().newCDPSession(page);
  const session = await within(attach);
  if (session.kind !== "answer") {
    void attach.then((late) => late.detach()).catch(() => {});
    return unread;
  }
  try {
    const alive = await within(
      session.value.send("Runtime.evaluate", { expression: "0" }),
    );
    if (alive.kind !== "answer") {
      return { ...unread, mainThread: reading(alive, "answers", "silent") };
    }
    const frames = await nativeFrames(session.value);
    const fired = await within(
      session.value.send("Runtime.evaluate", {
        expression: "new Promise((done) => setTimeout(done, 50))",
        awaitPromise: true,
      }),
    );
    return {
      mainThread: "answers",
      frames,
      pageTimers: reading(fired, "fire", "stuck"),
    };
  } finally {
    void session.value.detach().catch(() => {});
  }
}

/** Read the stalled page. Every call gives up after `answerMs`. */
export async function readHangReport(
  page: Page,
  browser: Browser,
): Promise<HangReport> {
  const started = Date.now();
  const opened = await within(browser.newBrowserCDPSession());
  const host = opened.kind === "answer" ? opened.value : null;
  try {
    const before = host == null ? null : await processes(host);
    const report = await readPage(page);
    const waited = Date.now() - started;
    if (waited < cpuSpanMs) {
      await new Promise((resolve) => setTimeout(resolve, cpuSpanMs - waited));
    }
    const after = host == null ? null : await processes(host);
    const span = (Date.now() - started) / 1_000;
    const cpu =
      before == null || after == null
        ? []
        : after.flatMap((now) => {
            const then = before.find((info) => info.id === now.id);
            return then == null
              ? []
              : [
                  {
                    type: now.type,
                    pid: now.id,
                    msPerSecond: Math.round(((now.cpuTime - then.cpuTime) * 1_000) / span),
                  },
                ];
          });
    return { ...report, cpu };
  } finally {
    void host?.detach().catch(() => {});
  }
}

/** One short line, so the CI log prints it under the failure. */
export function formatHangReport(report: HangReport): string {
  const cpu =
    report.cpu.length === 0
      ? "unread"
      : report.cpu
          .map(({ type, msPerSecond }) => `${type.replace(/^.*\./, "")} ${msPerSecond}`)
          .join(", ");
  return [
    `main thread ${report.mainThread}`,
    `frames ${report.frames}`,
    `page timers ${report.pageTimers}`,
    `cpu ms/s: ${cpu}`,
  ].join("; ");
}
