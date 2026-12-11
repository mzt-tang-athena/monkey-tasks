import { beforeEach, describe, expect, it } from "vitest";
import { readBreadcrumbs, resetBreadcrumbs } from "@/lib/breadcrumbs";
import { createMemoryVault } from "./adapters/memory";
import { laneBusy, onLaneEvent, resetLane, runInLane } from "./lane";

// One lane runs every note write, one job at a time (ADR
// 20261210-how-the-app-writes-the-vault). The lane tells listeners
// when a job starts and when its queue drains, and leaves one
// breadcrumb per job so a crash log shows one sequence.

beforeEach(() => {
  resetLane();
  resetBreadcrumbs();
});

function turn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("the vault lane", () => {
  it("runs one job at a time, in call order", async () => {
    const vault = createMemoryVault();
    const events: string[] = [];
    let running = 0;
    let most = 0;
    const job = (name: string) =>
      runInLane(name, vault, async () => {
        running += 1;
        most = Math.max(most, running);
        events.push(`start ${name}`);
        await turn();
        events.push(`end ${name}`);
        running -= 1;
      });

    await Promise.all([job("a"), job("b"), job("c")]);

    expect(most).toBe(1);
    expect(events).toEqual([
      "start a",
      "end a",
      "start b",
      "end b",
      "start c",
      "end c",
    ]);
  });

  it("hands its job the writer, and a failure still frees the lane", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": "old" });
    await expect(
      runInLane("bad", vault, async (writer) => {
        await writer.write("memory://vault/Tasks/Call.md", "new");
        throw new Error("write failed");
      }),
    ).rejects.toThrow("write failed");

    expect(vault.hooks.read("Tasks/Call.md")).toBe("new");
    expect(laneBusy()).toBe(false);
    await expect(runInLane("next", vault, async () => "ran")).resolves.toBe("ran");
  });

  it("says a job started once, and idle once its queue drains", async () => {
    const vault = createMemoryVault();
    const events: string[] = [];
    const stop = onLaneEvent((event) =>
      events.push(event.state === "start" ? `start ${event.label}` : "idle"),
    );
    const held = Promise.withResolvers<void>();
    const first = runInLane("press", vault, () => held.promise);
    const second = runInLane("tick", vault, async () => undefined);
    await turn();
    expect(events).toEqual(["start press"]);

    held.resolve();
    await Promise.all([first, second]);
    stop();

    expect(events).toEqual(["start press", "start tick", "idle"]);
    expect(laneBusy()).toBe(false);
  });

  it("marks a press so the bridge defers the task read", async () => {
    const vault = createMemoryVault();
    const seen: boolean[] = [];
    const stop = onLaneEvent((event) => {
      if (event.state === "start") {
        seen.push(event.defersTaskRead);
      }
    });

    await runInLane("tick", vault, async () => undefined);
    await runInLane("press done", vault, async () => undefined, {
      defersTaskRead: true,
    });
    stop();

    expect(seen).toEqual([false, true]);
  });

  it("leaves one breadcrumb per job with a running number", async () => {
    const vault = createMemoryVault();

    await runInLane("tick", vault, async () => undefined);
    await runInLane("press done", vault, async () => undefined);

    expect(
      readBreadcrumbs().map((crumb) => [crumb.kind, crumb.detail]),
    ).toEqual([
      ["lane", "#1 tick"],
      ["lane", "#2 press done"],
    ]);
  });

  it("keeps running after a caller resets the lane", async () => {
    const vault = createMemoryVault();
    await runInLane("tick", vault, async () => undefined);
    resetLane();

    await runInLane("press", vault, async () => undefined);

    expect(readBreadcrumbs().at(-1)?.detail).toBe("#1 press");
  });
});
