import type { CDPSession, Page } from "@playwright/test";

type PausedFrame = {
  functionName: string;
  url: string;
  location: { scriptId: string; lineNumber: number; columnNumber: number };
};

type Paused = { reason: string; callFrames: PausedFrame[] };

const answerWaitMs = 1_000;
const pauseWaitMs = 5_000;
const framesShown = 25;
const sourceAround = 80;

/**
 * Enable the page's debugger before the test runs. A page whose main
 * thread spins answers no new CDP domain, so a stall can only be
 * paused through a debugger that is already on (ticket
 * 20261210-reorder-sort-press-flake).
 */
export async function attachStallDebugger(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  return cdp;
}

function within<T>(ms: number, work: Promise<T>): Promise<T | "late"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function answers(cdp: CDPSession): Promise<string> {
  const start = Date.now();
  const reply = await within(
    answerWaitMs,
    cdp.send("Runtime.evaluate", { expression: "0" }).then(
      () => null,
      (error: unknown) => `page is gone: ${String(error)}`,
    ),
  );
  return reply === null ? `page answered in ${Date.now() - start} ms, so no stall` : reply;
}

async function excerpt(
  cdp: CDPSession,
  sources: Map<string, string>,
  frame: PausedFrame,
): Promise<string> {
  const { scriptId, lineNumber, columnNumber } = frame.location;
  if (!sources.has(scriptId)) {
    const source = await cdp
      .send("Debugger.getScriptSource", { scriptId })
      .then((result) => result.scriptSource)
      .catch(() => "");
    sources.set(scriptId, source);
  }
  const line = sources.get(scriptId)?.split("\n")[lineNumber] ?? "";
  return line.slice(Math.max(0, columnNumber - sourceAround), columnNumber + sourceAround);
}

/**
 * Name where a stalled page's script runs. A page that still answers
 * is left alone: a pause in a page that runs freely can close it. A
 * stalled page is paused, named and resumed. The first two lines fit
 * a reporter's short excerpt: the stall, then the frame names,
 * innermost first.
 */
export async function stalledStack(cdp: CDPSession): Promise<string> {
  const reply = await answers(cdp);
  if (reply !== "late") {
    return reply;
  }
  const answer = `page did not answer in ${answerWaitMs} ms`;
  let paused: (event: Paused) => void = () => undefined;
  const pause = new Promise<Paused>((resolve) => {
    paused = resolve;
  });
  cdp.once("Debugger.paused", (event) => paused(event as Paused));
  const refused = cdp.send("Debugger.pause").then(
    () => pause,
    (error: unknown) => `pause failed: ${String(error)}`,
  );
  const event = await within(pauseWaitMs, Promise.race<Paused | string>([pause, refused]));
  if (typeof event === "string") {
    await cdp.detach().catch(() => undefined);
    return event === "late"
      ? `${answer}\nno script ran for ${pauseWaitMs} ms: the main thread is idle or blocked outside script`
      : `${answer}\n${event}`;
  }
  const frames = event.callFrames.slice(0, framesShown);
  const names = frames.map((frame) => frame.functionName || "(anonymous)");
  const sources = new Map<string, string>();
  const lines = [answer, `paused (${event.reason}): ${names.join(" < ")}`];
  for (const frame of frames) {
    const { lineNumber, columnNumber } = frame.location;
    const file = frame.url.split("/").pop() || "(inline)";
    const near = await excerpt(cdp, sources, frame);
    lines.push(
      `${frame.functionName || "(anonymous)"} ${file}:${lineNumber + 1}:${columnNumber + 1} | ${near}`,
    );
  }
  await cdp.send("Debugger.resume").catch(() => undefined);
  return lines.join("\n");
}
