import type { Browser, CDPSession, Page } from "@playwright/test";

export type HangReport = {
  mainThread: "answers" | "silent" | "unread";
  nativeFrames: "drawing" | "stopped" | "unread";
  testClockTimers: "fire" | "stuck" | "unread";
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

async function readNativeFramesInIsolatedWorld(
  session: CDPSession,
): Promise<HangReport["nativeFrames"]> {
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
  const unread = {
    mainThread: "unread",
    nativeFrames: "unread",
    testClockTimers: "unread",
  } as const;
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
    const nativeFrames = await readNativeFramesInIsolatedWorld(session.value);
    const fired = await within(
      session.value.send("Runtime.evaluate", {
        expression: "new Promise((done) => setTimeout(done, 50))",
        awaitPromise: true,
      }),
    );
    return {
      mainThread: "answers",
      nativeFrames,
      testClockTimers: reading(fired, "fire", "stuck"),
    };
  } finally {
    void session.value.detach().catch(() => {});
  }
}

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

export function formatHangReport(report: HangReport): string {
  const cpu =
    report.cpu.length === 0
      ? "unread"
      : report.cpu
          .map(({ type, msPerSecond }) => `${type.replace(/^.*\./, "")} ${msPerSecond}`)
          .join(", ");
  return [
    `main thread ${report.mainThread}`,
    `native frames ${report.nativeFrames}`,
    `test clock timers ${report.testClockTimers}`,
    `cpu ms/s: ${cpu}`,
  ].join("; ");
}
