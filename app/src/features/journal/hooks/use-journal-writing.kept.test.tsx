import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", async (load) => {
  const web = await load<typeof import("react-native")>();
  return { ...web, Platform: { ...web.Platform, OS: "android" } };
});
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});
vi.mock("@/lib/vault/vault-provider", async () => {
  const { device } = await import("@/lib/vault/killable-device");
  return { useVault: () => ({ adapter: device.vault, root: device.root, booted: true }) };
});

import { dailyPath } from "@/lib/journal/daily-note";
import { MEMORY_ROOT, type VaultSeed } from "@/lib/vault/adapters/memory";
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";
import { openJournal, restartApp, startApp, type JournalApp } from "@/testing/journal-app";
import {
  boot,
  bootFromDisk,
  device,
  installKillableDisk,
  kill,
  restoreDisk,
  type KillPoint,
} from "@/lib/vault/killable-device";

const day = "2026-12-25";
const nextDay = "2026-12-26";
const breakfast = "9:00\n- breakfast\n";
const seed = { [dailyPath(day)]: breakfast };

beforeEach(() => {
  installKillableDisk();
  device.root = MEMORY_ROOT;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T22:00:20`));
});

afterEach(() => {
  vi.useRealTimers();
  restoreDisk();
});

async function typeLine(app: JournalApp, text: string) {
  await app.step(() => app.writing().start());
  await app.step(() => app.writing().setText(text));
}

async function lineThatFailed(text = "eggs") {
  const app = await startApp(seed);
  await typeLine(app, text);
  app.failWrites(day);
  await app.step(() => app.writing().close());
  return app;
}

describe("a line whose save failed", () => {
  it("lands once after its toast is dismissed and the app is killed", async () => {
    const app = await lineThatFailed();
    await app.step(() => app.writing().dismiss());
    const next = await restartApp(app);

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(next.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  it("lands on its own day when the app opens the next day, and a toast names that day", async () => {
    const app = await lineThatFailed();
    const next = await restartApp(app, { at: `${nextDay}T08:00:00` });

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(next.note(nextDay)).toBe("");
    expect(next.writing().toast?.message).toBe("Saved the line you wrote on Friday 25.");
    expect(next.writing().toast?.waits).toBe(false);
    await next.step(() => next.writing().dismiss());
    expect(next.writing().toast).toBeNull();
  });

  it("lands beside what another app wrote while this one was closed", async () => {
    const app = await lineThatFailed();
    const next = await restartApp(app, {
      change: () => ({
        [dailyPath(day)]: "9:00\n- breakfast\n- juice\n\n21:00\n- from the desktop\n",
      }),
    });

    expect(next.note(day)).toBe(
      "9:00\n- breakfast\n- juice\n\n21:00\n- from the desktop\n\n22:00\n- eggs\n",
    );
  });

  it("stays deleted when it had landed after all and another app deleted it", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    const next = await restartApp(app, { change: () => seed });

    expect(next.note(day)).toBe(breakfast);
    expect(appFiles.files.size).toBe(0);
  });

  it("shows on the page and raises its toast when its save fails again after a new start", async () => {
    const app = await lineThatFailed();
    const next = await restartApp(app, { failedWrites: [day] });

    expect(next.note(day)).toBe(breakfast);
    expect(next.drawn()).toEqual(["9:00 / breakfast", "22:00 / eggs"]);
    expect(next.writing().toast?.waits).toBe(true);
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });

  it("names its day in the toast when its save fails again the next day", async () => {
    const app = await lineThatFailed();
    const next = await restartApp(app, { at: `${nextDay}T08:00:00`, failedWrites: [day] });

    expect(next.drawn()).toEqual([]);
    expect(next.writing().toast?.message).toContain("for Friday 25");
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });

  it("stays out of another vault folder, and lands when its own folder is back", async () => {
    const app = await lineThatFailed();
    device.root = `${MEMORY_ROOT}/Other`;
    const other = await restartApp(app, {
      at: `${day}T22:05:00`,
      change: (notes) => ({ ...notes, "Other/Note.md": "" }),
    });
    expect(Object.keys(device.memory.hooks.files())).toEqual([dailyPath(day), "Other/Note.md"]);
    expect(other.note(day)).toBe(breakfast);
    await typeLine(other, "typed in the other folder");

    device.root = MEMORY_ROOT;
    const back = await restartApp(other);
    expect(back.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });

  it("lands although another kept line does not read", async () => {
    const app = await lineThatFailed();
    const torn = "file:///documents/monkey-tasks-journal-line-7.json";
    appFiles.files.set(torn, '{"root":"memory://vault","line":{"id":7}}');
    const next = await restartApp(app);

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(appFiles.files.has(torn)).toBe(true);
  });
});

describe("a line of another vault folder", () => {
  const other = `${MEMORY_ROOT}/Other`;
  const otherNote = `Other/${dailyPath(day)}`;

  async function failedLineThenOtherFolder() {
    const app = await startApp({ ...seed, "Other/Note.md": "" });
    await typeLine(app, "eggs");
    app.failWrites(day);
    await app.step(() => app.writing().close());
    await app.openFolder(other);
    return app;
  }

  it("leaves the page with its toast, and stays out of the new folder's note", async () => {
    const app = await failedLineThenOtherFolder();
    expect(app.writing().toast).toBeNull();
    expect(app.writing().editor).toBeNull();
    expect(app.drawn()).toEqual([]);

    await typeLine(app, "toast");
    await app.step(() => app.writing().close());
    expect(device.memory.hooks.read(otherNote)).toBe("22:00\n- toast\n");
    expect(app.note(day)).toBe(breakfast);
  });

  it("lands once its own folder is open again", async () => {
    const app = await failedLineThenOtherFolder();
    await app.openFolder(MEMORY_ROOT);

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(device.memory.hooks.read(otherNote)).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  it.each(["lands", "fails"] as const)("is saved once when its save %s after the folder changed", async (outcome) => {
    const app = await startApp({ ...seed, "Other/Note.md": "" });
    const writes = app.holdWrites();
    await app.act(() => app.writing().start());
    await app.act(() => app.writing().setText("eggs"));
    await app.act(() => app.writing().close());
    await waitFor(() => expect(writes.waiting()).toBe(1));
    device.root = other;
    await app.act(() => app.writing().dismiss());
    await app.act(() => app.rerender());
    await writes.next(outcome);
    await writes.release();
    await app.settle();
    expect(app.writing().toast).toBeNull();
    await app.openFolder(MEMORY_ROOT);

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(device.memory.hooks.read(otherNote)).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });
});

it("keeps keys typed before a folder is picked once there is one", async () => {
  boot(seed);
  (device as { root: string | null }).root = null;
  const app = await openJournal();
  await typeLine(app, "eggs");
  expect(appFiles.files.size).toBe(0);
  await app.openFolder(MEMORY_ROOT);
  expect(appFiles.files.size).toBe(1);
  const next = await restartApp(app);

  expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
});

describe("a start that cannot read the note at first", () => {
  it("leaves a line that landed as the only one, and asks", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    device.killPoint = { op: device.ops.length + 3, when: "during" };
    await app.step(() => app.writing().close());
    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    const next = await restartApp(app, { at: `${nextDay}T08:00:00`, failedReads: [day] });

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(next.writing().toast?.waits).toBe(true);
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    expect(appFiles.files.size).toBe(0);
  });

  it("does not double a line that landed when the read before a Retry fails", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().setText("eggs\ntoast"));
    device.memory.hooks.failNext("read", `${day}.md`);
    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n- toast\n`);
  });

  it("does not double a line that landed when neither the app nor a Retry can read the note", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    app.failSilentlyAfterLanding();
    app.failReads(0);
    await app.step(() => {
      app.writing().close();
    });
    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });

  it("does not double a line that landed when two Retries cannot read the note", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().setText("eggs\ntoast"));
    app.failReads(2);
    await app.step(() => app.writing().toast?.retry());
    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n- toast\n`);
  });

  it("keeps a deletion until it can be saved", async () => {
    const app = await startApp({ [dailyPath(day)]: `${breakfast}\n12:00\n- lunch\n` });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(""));
    const next = await restartApp(app, { at: `${nextDay}T08:00:00`, failedReads: [day] });
    expect(next.note(day)).toBe(`${breakfast}\n12:00\n- lunch\n`);
    expect(appFiles.files.size).toBe(1);

    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(breakfast);
    expect(appFiles.files.size).toBe(0);
  });
});

describe("a phone with no room left", () => {
  it("keeps the older copy, writes no note and says so", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    appFiles.failWrites();
    await app.step(() => app.writing().close());
    expect(app.note(day)).toBe(breakfast);
    expect(app.writing().toast?.message).toBe(
      "Couldn't save the line. This device has no room to keep it.",
    );
    kill();
    appFiles.reset();
    const next = await restartApp(app);

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });
});

describe("keys no save has seen", () => {
  it("land after the app is killed", async () => {
    const app = await startApp(seed);
    await typeLine(app, "egg");
    await app.step(() => app.writing().setText("eggs"));
    const next = await restartApp(app);

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  });

  it("land in the old block they were typed in", async () => {
    const app = await startApp(seed);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("breakfast\neggs"));
    const next = await restartApp(app);

    expect(next.note(day)).toBe("9:00\n- breakfast\n- eggs\n");
  });

  it.each<[KillPoint["when"], string]>([
    ["before", breakfast],
    ["during", `${breakfast}\n22:00\n- eggs\n`],
  ])("join the line whose save the app died %s", async (when, noteAtTheKill) => {
    const app = await startApp(seed);
    const writes = app.holdWrites();
    await app.step(() => app.writing().start());
    await app.act(() => app.writing().save("eggs"));
    await waitFor(() => expect(writes.waiting()).toBe(1));
    await app.act(() => app.writing().setText("eggs\ntoast"));
    device.killPoint = { op: device.ops.length + 1, when };
    await writes.next("lands");
    expect(app.note(day)).toBe(noteAtTheKill);

    const next = await restartApp(app);
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n- toast\n`);
  });

  it("keep the food tag a save would have added", async () => {
    const app = await startApp(seed, (name) => name === "Egg");
    await typeLine(app, "[[Egg]]");
    const next = await restartApp(app);

    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- [[Egg]] #food\n`);
  });

  it("leave nothing behind when they are erased", async () => {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    await app.step(() => app.writing().setText(""));
    expect(appFiles.files.size).toBe(0);
    const next = await restartApp(app);

    expect(next.note(day)).toBe(breakfast);
  });
});

describe("a kept edit whose save may have landed", () => {
  async function killedAfterLanding(note: string) {
    const app = await startApp(seed);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("breakfast\neggs"));
    device.killPoint = { op: device.ops.length + 3, when: "during" };
    await app.step(() => app.writing().close());
    expect(app.note(day)).toBe("9:00\n- breakfast\n- eggs\n");
    return restartApp(app, { change: () => ({ [dailyPath(day)]: note }) });
  }

  it("asks before it saves when another app rewrote the block", async () => {
    const reworded = "9:00\n- breakfast\n- eggs on toast\n";
    const next = await killedAfterLanding(reworded);
    expect(next.note(day)).toBe(reworded);
    expect(next.writing().toast?.waits).toBe(true);
  });

  it("is found when another app added a line to the block", async () => {
    const longer = "9:00\n- breakfast\n- eggs\n- juice\n";
    const next = await killedAfterLanding(longer);
    expect(next.note(day)).toBe(longer);
    expect(next.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });
});

describe("a kept line whose save may have landed", () => {
  async function killedAfterLanding(change: (notes: VaultSeed) => VaultSeed) {
    const app = await startApp(seed);
    await typeLine(app, "eggs");
    const op = device.ops.length + 3;
    device.killPoint = { op, when: "during" };
    await app.step(() => app.writing().close());
    expect(device.ops[op - 1]).toBe("note write");
    return restartApp(app, { change });
  }

  it("is found when another app added a line to its block", async () => {
    const next = await killedAfterLanding((notes) => ({
      [dailyPath(day)]: `${notes[dailyPath(day)]}- juice\n`,
    }));
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n- juice\n`);
    expect(next.writing().toast).toBeNull();
  });

  it("asks before it saves when another app rewrote the block of that minute", async () => {
    const next = await killedAfterLanding(() => ({
      [dailyPath(day)]: `${breakfast}\n22:00\n- eggs on toast\n`,
    }));
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs on toast\n`);
    expect(next.writing().toast?.waits).toBe(true);
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs on toast\n\n22:00\n- eggs\n`);
  });
});

it("hands the kept lines to the page opened last, so two pages never save one line twice", async () => {
  const app = await lineThatFailed();
  const second = await openJournal();
  await second.settle();
  await app.step(() => app.writing().toast?.retry());
  await second.settle();

  expect(second.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
});

it("leaves a line queued on an older page to the page opened last", async () => {
  const app = await startApp(seed);
  const writes = app.holdWrites();
  await app.act(() => app.writing().start());
  await app.act(() => app.writing().setText("eggs"));
  await app.act(() => app.writing().close());
  await waitFor(() => expect(writes.waiting()).toBe(1));
  await app.act(() => app.writing().startMention());
  await app.act(() => app.writing().setText("toast"));
  await app.act(() => app.writing().close());
  const second = await openJournal();
  await writes.release();
  await app.settle();
  await second.settle();
  await app.settle();

  expect(second.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n\n22:00\n- toast\n`);
});

it("leaves unsaved keys to the page opened last, so the older one adds nothing", async () => {
  const app = await startApp(seed);
  await typeLine(app, "eggs");
  const second = await openJournal();
  await second.settle();
  await app.step(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  expect(app.drawn()).toEqual(["9:00 / breakfast", "22:00 / eggs"]);
  await app.step(() => app.writing().close());
  await second.settle();

  expect(second.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
  expect(app.writing().toast).toBeNull();
});

it("writes no file for keys on an older page", async () => {
  const app = await startApp(seed);
  await app.step(() => app.writing().start());
  const second = await openJournal();
  await second.settle();
  await app.step(() => app.writing().setText("eggs"));

  expect(appFiles.files.size).toBe(0);
});

it("gives a new line a name of its own beside a kept one", async () => {
  const app = await lineThatFailed();
  const next = await restartApp(app, { failedWrites: [day] });
  await typeLine(next, "toast");
  expect(appFiles.files.size).toBe(2);
  await next.step(() => next.writing().close());

  expect(next.note(day)).toBe(`${breakfast}\n22:00\n- toast\n\n22:00\n- eggs\n`);
});

it("raises no toast while the lines of the last run are being saved", async () => {
  const app = await lineThatFailed();
  kill();
  app.unmount();
  bootFromDisk();
  const next = await openJournal();
  const writes = next.holdWrites();
  await waitFor(() => expect(writes.waiting()).toBe(1));

  expect(next.writing().toast).toBeNull();
  await writes.release();
  await next.settle();
  expect(next.note(day)).toBe(`${breakfast}\n22:00\n- eggs\n`);
});

type Step = {
  name: string;
  run: (app: JournalApp) => void | Promise<void>;
  leaves: string;
};

const scenarios: Record<string, Step[]> = {
  "a new line typed, saved, typed on and closed": [
    { name: "type", run: async (app) => {
      await app.act(() => app.writing().start());
      await app.act(() => app.writing().setText("eggs"));
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "Return", run: (app) => app.writing().save("eggs\n"), leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "type on", run: (app) => app.writing().setText("eggs\ntoast"), leaves: `${breakfast}\n22:00\n- eggs\n- toast\n` },
    { name: "close", run: (app) => app.writing().close(), leaves: `${breakfast}\n22:00\n- eggs\n- toast\n` },
  ],
  "a new line that fails twice before it lands": [
    { name: "type", run: async (app) => {
      await app.act(() => app.writing().start());
      await app.act(() => app.writing().setText("eggs"));
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "close", run: (app) => {
      app.failWrites(day, 2);
      app.writing().close();
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "Retry", run: (app) => app.writing().toast?.retry(), leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "Retry again", run: (app) => app.writing().toast?.retry(), leaves: `${breakfast}\n22:00\n- eggs\n` },
  ],
  "a new line that lands and reports an error": [
    { name: "type", run: async (app) => {
      await app.act(() => app.writing().start());
      await app.act(() => app.writing().setText("eggs"));
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "Return", run: (app) => {
      app.failSilentlyAfterLanding();
      app.writing().save("eggs\n");
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "type on", run: (app) => app.writing().setText("eggs\ntoast"), leaves: `${breakfast}\n22:00\n- eggs\n- toast\n` },
    { name: "close", run: (app) => app.writing().close(), leaves: `${breakfast}\n22:00\n- eggs\n- toast\n` },
  ],
  "a bullet added to an old block": [
    { name: "type", run: async (app) => {
      await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
      await app.act(() => app.writing().setText("breakfast\neggs"));
    }, leaves: "9:00\n- breakfast\n- eggs\n" },
    { name: "close", run: (app) => {
      app.failWrites(day);
      app.writing().close();
    }, leaves: "9:00\n- breakfast\n- eggs\n" },
    { name: "Retry", run: (app) => app.writing().toast?.retry(), leaves: "9:00\n- breakfast\n- eggs\n" },
  ],
  "an old bullet deleted and one put in its place": [
    { name: "erase", run: async (app) => {
      await app.act(() => app.writing().edit(app.page().blocks, 0, 0));
      await app.act(() => app.writing().setText(""));
    }, leaves: "" },
    { name: "type", run: (app) => app.writing().setText("porridge"), leaves: "9:00\n- porridge\n" },
    { name: "close", run: (app) => app.writing().close(), leaves: "9:00\n- porridge\n" },
  ],
  "two lines, the second typed while the first one saves": [
    { name: "type", run: async (app) => {
      await app.act(() => app.writing().start());
      await app.act(() => app.writing().setText("eggs"));
    }, leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "Add", run: (app) => app.writing().startMention(), leaves: `${breakfast}\n22:00\n- eggs\n` },
    { name: "type the second", run: (app) => app.writing().setText("tea"), leaves: `${breakfast}\n22:00\n- eggs\n\n22:00\n- tea\n` },
    { name: "close", run: (app) => app.writing().close(), leaves: `${breakfast}\n22:00\n- eggs\n\n22:00\n- tea\n` },
  ],
};

async function play(steps: Step[], settles: boolean, killPoint: KillPoint | null) {
  const app = await startApp(seed);
  device.killPoint = killPoint;
  let before = breakfast;
  for (const step of steps) {
    await app.act(() => step.run(app));
    if (settles) {
      await app.settle();
    }
    if (device.dead) {
      return { app, allowed: [before, step.leaves] };
    }
    before = step.leaves;
  }
  await app.settle();
  return { app, allowed: [before] };
}

function normal(note: string): string {
  return note.trim();
}

describe("a kill at every step", () => {
  for (const [name, steps] of Object.entries(scenarios)) {
    for (const settles of [true, false]) {
      it(`neither loses nor doubles ${name}, ${settles ? "one step at a time" : "in one go"}`, async () => {
        const whole = await play(steps, settles, null);
        const total = device.ops.length;
        const last = steps[steps.length - 1].leaves;
        expect(normal(whole.app.note(day))).toBe(normal(last));
        expect(appFiles.files.size).toBe(0);
        whole.app.unmount();
        expect(total).toBeGreaterThan(5);

        const wrong: string[] = [];
        const askedAt: string[] = [];
        for (let op = 1; op <= total; op += 1) {
          for (const when of ["before", "during"] as const) {
            for (const at of [undefined, `${nextDay}T08:00:00`]) {
              appFiles.reset();
              vi.setSystemTime(new Date(`${day}T22:00:20`));
              const { app, allowed } = await play(steps, settles, { op, when });
              const label = device.ops[op - 1];
              const next = await restartApp(app, { at });
              const asks = next.writing().toast?.waits === true;
              if (asks) {
                askedAt.push(label);
                await next.step(() => next.writing().toast?.retry());
              }
              const note = next.note(day);
              const kept = [...appFiles.files.keys()];
              if (!allowed.some((text) => normal(text) === normal(note)) || next.note(nextDay) !== "" || kept.length > 0) {
                wrong.push(`${when} ${op} ${label}${at == null ? "" : ", next day"}: ${JSON.stringify({ note, kept })}`);
              }
              next.unmount();
            }
          }
        }
        expect(wrong).toEqual([]);
        expect(askedAt.length > 0).toBe(name === "an old bullet deleted and one put in its place");
      });
    }
  }
});
