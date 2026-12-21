import type { CDPSession } from "@playwright/test";
import { expect, test } from "../fixtures";
import { undated } from "../data";
import { listTab, row, useDueOrder } from "../locators";

type Frame = {
  functionName: string;
  url: string;
  location: { scriptId: string; lineNumber: number; columnNumber: number };
  callFrameId: string;
};

async function capture(cdp: CDPSession): Promise<string> {
  const paused = new Promise<{ reason: string; callFrames: Frame[] } | null>((resolve) => {
    cdp.on("Debugger.paused", (event) => resolve(event as never));
    setTimeout(() => resolve(null), 8_000);
  });
  await cdp.send("Debugger.pause").catch(() => undefined);
  const event = await paused;
  if (event == null) {
    return "no pause: the main thread ran no script for 8 s";
  }
  const lines: string[] = [`reason ${event.reason}`];
  const sources = new Map<string, string>();
  for (const frame of event.callFrames.slice(0, 30)) {
    const { scriptId, lineNumber, columnNumber } = frame.location;
    let source = sources.get(scriptId);
    if (source == null) {
      source = await cdp
        .send("Debugger.getScriptSource", { scriptId })
        .then((r) => r.scriptSource)
        .catch(() => "");
      sources.set(scriptId, source);
    }
    const text = source.split("\n")[lineNumber] ?? "";
    const near = text.slice(Math.max(0, columnNumber - 120), columnNumber + 120);
    lines.push(
      `${frame.functionName || "?"} ${frame.url.split("/").pop()}:${lineNumber}:${columnNumber} | ${near}`,
    );
  }
  const top = event.callFrames[0];
  if (top != null) {
    const probe = await cdp
      .send("Debugger.evaluateOnCallFrame", {
        callFrameId: top.callFrameId,
        expression: "JSON.stringify(window.__runaway)",
      })
      .then((r) => String(r.result.value))
      .catch((e) => `evaluate failed ${e}`);
    lines.push(`microtasks ${probe.slice(0, 3000)}`);
  }
  await cdp.send("Debugger.resume").catch(() => undefined);
  return lines.join("\n");
}

test.describe.configure({ mode: "parallel" });

for (let i = 0; i < 1500; i += 1) {
  test(`stall probe ${i}`, async ({ page }) => {
    test.setTimeout(45_000);
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      const state = { run: 0, max: 0, stacks: [] as string[] };
      w.__runaway = state;
      const original = window.queueMicrotask.bind(window);
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        state.run = 0;
      };
      window.queueMicrotask = (cb) => {
        if (state.run === 0) {
          channel.port2.postMessage(0);
        }
        state.run += 1;
        state.max = Math.max(state.max, state.run);
        if (state.run > 5000 && state.stacks.length < 6 && state.run % 1000 === 1) {
          state.stacks.push(String(new Error().stack));
        }
        original(cb);
      };
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Debugger.enable");
    const steps: string[] = [];
    const setup = (async () => {
      steps.push("goto");
      await page.goto("/");
      await expect(page.getByTestId("lists-toolbar")).toBeVisible();
      steps.push("main");
      await listTab(page, "Main").click();
      await expect(row(page, undated.second)).toBeVisible();
      steps.push("sort");
      await useDueOrder(page);
      steps.push("my order");
      await page.getByRole("button", { name: "sort list" }).click();
      await page.getByRole("radio", { name: "My order Drag rows to sort" }).click();
      steps.push("row");
      await row(page, undated.second).getByRole("button", { name: undated.second }).click();
      await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
      steps.push("done");
      return "done";
    })();
    setup.catch(() => undefined);
    const outcome = await Promise.race([
      setup,
      new Promise<string>((resolve) => setTimeout(() => resolve("stalled"), 12_000)),
    ]);
    if (outcome === "stalled") {
      const report = await capture(cdp);
      console.log(`STALL after ${steps.join(" > ")}\n${report}`);
      throw new Error(`STALL after ${steps.join(" > ")}\n${report}`);
    }
  });
}
