import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/vault/vault-provider", async () => {
  const { device } = await import("@/lib/vault/killable-device");
  return { useVault: () => ({ adapter: device.vault, root: device.root, booted: true }) };
});

import { dailyPath } from "@/lib/journal/daily-note";
import { runInLane } from "@/lib/vault/lane";
import { startApp, type JournalApp } from "@/testing/journal-app";
import { device } from "@/lib/vault/killable-device";

const day = "2026-12-25";
const breakfast = "9:00\n- breakfast\n- eggs\n";
const seed = { [dailyPath(day)]: breakfast };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T22:00:20`));
});

afterEach(() => {
  vi.useRealTimers();
});

async function typeNew(app: JournalApp, text: string) {
  await app.act(() => app.writing().startMention());
  await app.act(() => app.writing().setText(text));
}

describe("a failed deletion", () => {
  async function deletionFails() {
    const app = await startApp(seed);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("breakfast"));
    app.failWrites(day);
    await app.step(() => app.writing().close());
    expect(app.note(day)).toBe(breakfast);
    return app;
  }

  it("lands on Retry when another app added a block that reads like its result", async () => {
    const app = await deletionFails();
    app.outside(day, `${breakfast}\n9:00\n- breakfast\n`);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe("9:00\n- breakfast\n\n9:00\n- breakfast\n");
    expect(app.writing().toast).toBeNull();
  });
});

describe("a save that landed and then reported an error", () => {
  it("deletes nothing twice when another app writes the old block back beside it", async () => {
    const app = await startApp(seed);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("breakfast"));
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    app.outside(day, `${app.note(day)}\n${breakfast}`);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`9:00\n- breakfast\n\n${breakfast}`);
    expect(app.writing().toast).toBeNull();
  });

  it("writes a new line once when another app rewords it before Retry", async () => {
    const app = await startApp(seed);
    await typeNew(app, "toast");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    app.outside(day, `${breakfast}\n22:00\n- toast and jam\n`);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- toast and jam\n`);
    expect(app.writing().toast).toBeNull();
  });
});

describe("a line you leave while an earlier save runs", () => {
  async function twoLinesBehindASave() {
    const app = await startApp(seed);
    const writes = app.holdWrites();
    await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.act(() => app.writing().setText("breakfast\neggs\ntoast"));
    await app.act(() => app.writing().save("breakfast\neggs\ntoast\n"));
    await typeNew(app, "tea");
    await typeNew(app, "walk");
    await app.act(() => app.writing().startMention());
    return { app, writes };
  }

  it("stays on the page until its own save lands", async () => {
    const { app, writes } = await twoLinesBehindASave();
    const all = ["9:00 / breakfast / eggs / toast", "22:00 / tea", "22:00 / walk"];
    expect(app.drawn()).toEqual(all);
    await writes.next("lands");
    expect(app.drawn()).toEqual(all);
    await writes.release();
    await app.settle();
    expect(app.drawn()).toEqual(all);
    expect(app.note(day)).toBe(
      "9:00\n- breakfast\n- eggs\n- toast\n\n22:00\n- tea\n\n22:00\n- walk\n",
    );
  });

  it("opens again on a tap and lands once with the keys typed then", async () => {
    const { app, writes } = await twoLinesBehindASave();
    await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
    expect(app.writing().editor?.text).toBe("tea");
    await app.act(() => app.writing().setText("tea\nmilk"));
    await app.act(() => app.writing().close());
    await writes.release();
    await app.settle();

    expect(app.note(day)).toBe(
      "9:00\n- breakfast\n- eggs\n- toast\n\n22:00\n- tea\n- milk\n\n22:00\n- walk\n",
    );
  });

  it("stays on the page after its save fails", async () => {
    const app = await startApp(seed);
    await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.act(() => app.writing().setText("breakfast\neggs\ntoast"));
    app.failWrites(day);
    await app.step(() => app.writing().save("breakfast\neggs\ntoast\n"));
    await app.act(() => app.writing().startMention());
    expect(app.drawn()).toEqual(["9:00 / breakfast / eggs / toast"]);
  });
});

it("opens the block you tap when a deletion waits above it", async () => {
  const app = await startApp({ [dailyPath(day)]: `8:00\n- up\n\n${breakfast}\n10:00\n- walk\n` });
  await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
  await app.act(() => app.writing().setText(""));
  const writes = app.holdWrites();
  await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.act(() => app.writing().setText("breakfast"));
  await app.act(() => app.writing().edit(app.page().blocks, app.page().blocks.length - 1, 0));

  expect(app.writing().editor?.text).toBe("walk");
  await app.act(() => app.writing().setText("walk\nrun"));
  await app.act(() => app.writing().close());
  await writes.release();
  await app.settle();
  expect(app.note(day)).toBe("9:00\n- breakfast\n\n10:00\n- walk\n- run\n");
});

describe("the save queue", () => {
  it("saves the next line after a save that throws, then the line that threw", async () => {
    let throwsNext = false;
    const app = await startApp(seed, (name) => {
      if (throwsNext && name === "Bad") {
        throwsNext = false;
        throw new Error("the food list broke");
      }
      return false;
    });
    const writes = app.holdWrites();
    await typeNew(app, "walk");
    await typeNew(app, "[[Bad]]");
    await typeNew(app, "tea");
    await app.act(() => app.writing().close());
    throwsNext = true;
    await writes.release();
    await app.settle();

    expect(throwsNext).toBe(false);
    expect(app.note(day)).toBe(
      `${breakfast}\n22:00\n- walk\n\n22:00\n- tea\n\n22:00\n- [[Bad]]\n`,
    );
    expect(app.writing().toast).toBeNull();
  });

  it("waits for a vault job that writes the same note before it reads", async () => {
    const app = await startApp(seed);
    await typeNew(app, "tea");
    app.failWrites(day);
    await app.step(() => app.writing().close());
    let finish = () => {};
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const other = runInLane("other", device.vault!, async () => {
      await held;
      app.outside(day, `${breakfast}\n21:00\n- done by a button\n`);
    });
    await app.act(() => app.writing().toast?.retry());
    await act(async () => {
      finish();
      await other;
    });
    await app.settle();

    expect(app.note(day)).toBe(`${breakfast}\n21:00\n- done by a button\n\n22:00\n- tea\n`);
    expect(app.writing().toast).toBeNull();
  });

  it("saves again after a Retry tapped during a save of the same text that then fails", async () => {
    const app = await startApp(seed);
    await typeNew(app, "tea");
    app.failWrites(day);
    await app.step(() => app.writing().save("tea\n"));
    const { retry } = app.writing().toast!;
    const writes = app.holdWrites();
    await app.act(() => app.writing().save("tea\n"));
    await app.act(() => retry());
    await writes.next("fails");
    await writes.release();
    await app.settle();

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- tea\n`);
    expect(app.writing().toast).toBeNull();
  });

  it("keeps a line open when an older close of the same text lands late", async () => {
    const app = await startApp(seed);
    const writes = app.holdWrites();
    await typeNew(app, "tea");
    await app.act(() => app.writing().close());
    await app.act(() => app.writing().setText("tea\nmilk"));
    await app.act(() => app.writing().close());
    await app.act(() => app.writing().setText("tea"));
    await writes.next("lands");

    expect(app.writing().editor?.text).toBe("tea");
    await writes.release();
    await app.settle();
  });
});
