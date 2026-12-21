import type { CDPSession, Page } from "@playwright/test";

type PausedFrame = {
  functionName: string;
  url: string;
  location: { scriptId: string; lineNumber: number; columnNumber: number };
};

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

/** Pause the page's script and name where it runs, then resume it. */
export async function stalledStack(cdp: CDPSession): Promise<string> {
  const paused = new Promise<{ reason: string; callFrames: PausedFrame[] } | null>(
    (resolve) => {
      cdp.once("Debugger.paused", (event) => resolve(event as never));
      setTimeout(() => resolve(null), pauseWaitMs);
    },
  );
  await cdp.send("Debugger.pause").catch(() => undefined);
  const event = await paused;
  if (event == null) {
    return `no script ran for ${pauseWaitMs} ms: the main thread is idle or blocked outside script`;
  }
  const sources = new Map<string, string>();
  const lines = [`paused: ${event.reason}`];
  for (const frame of event.callFrames.slice(0, framesShown)) {
    const { scriptId, lineNumber, columnNumber } = frame.location;
    if (!sources.has(scriptId)) {
      const source = await cdp
        .send("Debugger.getScriptSource", { scriptId })
        .then((result) => result.scriptSource)
        .catch(() => "");
      sources.set(scriptId, source);
    }
    const line = sources.get(scriptId)?.split("\n")[lineNumber] ?? "";
    const near = line.slice(
      Math.max(0, columnNumber - sourceAround),
      columnNumber + sourceAround,
    );
    const file = frame.url.split("/").pop() || "(inline)";
    lines.push(
      `${frame.functionName || "(anonymous)"} ${file}:${lineNumber + 1}:${columnNumber + 1} | ${near}`,
    );
  }
  await cdp.send("Debugger.resume").catch(() => undefined);
  return lines.join("\n");
}
