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
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";
import { restartApp, startApp, type JournalApp } from "@/testing/journal-app";
import { installKillableDisk, restoreDisk } from "@/lib/vault/killable-device";

const day = "2026-12-25";
const before = "8:00\n- early\n\n9:00\n- milk\n\n12:00\n- noon\n";

beforeEach(() => {
  installKillableDisk();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T22:00:20`));
});

afterEach(() => {
  vi.useRealTimers();
  restoreDisk();
});

const saves: Record<string, (app: JournalApp) => Promise<void>> = {
  "landed and reported an error": async (app) => {
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().dismiss());
  },
  "landed as the app died": async (app) => {
    app.dieAfterLanding();
    await app.step(() => app.writing().close());
  },
  "landed where neither the app nor a Retry could read it": async (app) => {
    app.failSilentlyAfterLanding();
    const writes = app.holdWrites();
    await app.act(() => app.writing().close());
    app.failReads(99);
    await writes.next("lands");
    await app.settle();
    await app.step(() => app.writing().toast?.retry());
  },
  "failed": async (app) => {
    app.failWrites(day);
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().dismiss());
  },
  "could not read the note": async (app) => {
    app.failReads(2);
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().dismiss());
  },
  "never ran": async () => undefined,
};

async function changeMilk(text: string) {
  const app = await startApp({ [dailyPath(day)]: before });
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText(text));
  return app;
}

async function startAfter(app: JournalApp, outside: (note: string) => string) {
  let theirs = "";
  const next = await restartApp(app, {
    change: (notes) => {
      theirs = outside(notes[dailyPath(day)] ?? "");
      return { ...notes, [dailyPath(day)]: theirs };
    },
  });
  return { next, theirs };
}

const undoes = () => before;
const addsATwin = (note: string) => `${note}\n9:00\n- milk\n`;
const addsATwinOnTop = (note: string) => `9:00\n- milk\n\n${note}`;
const rewords = (note: string) => note.replace(/- (oat )?milk/, "- soy milk");
const takesItOut = (note: string) => note.replace("9:00\n- milk\n\n", "");
const retimes = (note: string) => note.replace("9:00\n", "9:30\n");
const retimesAndAddsATwin = (note: string) => addsATwin(retimes(note));
const addsTheirs = (note: string) => `${note}\n23:00\n- theirs\n`;

describe("an edit of a block", () => {
  const text = "oat milk";
  const changed = (note: string) => note.replace("9:00\n- milk\n\n12:00", "9:00\n- oat milk\n\n12:00");
  const landed = changed(before);

  describe.each(["landed and reported an error", "landed as the app died"])("whose save %s", (how) => {
    it.each([
      ["nothing changed", (note: string) => note],
      ["another device undid it", undoes],
      ["another device added a block with the old text", addsATwin],
      ["another device put the old text on top", addsATwinOnTop],
      ["another device reworded the block", rewords],
      ["another device moved the block to another time", retimes],
      ["another device moved it and added the old text", retimesAndAddsATwin],
      ["another device added a block of its own", addsTheirs],
    ])("leaves the note as it is when %s", async (_outside, outside) => {
      const app = await changeMilk(text);
      await saves[how](app);
      expect(app.note(day)).toBe(landed);
      const { next, theirs } = await startAfter(app, outside);

      expect(next.note(day)).toBe(theirs);
    });
  });

  it.each([
    "landed as the app died",
    "landed where neither the app nor a Retry could read it",
  ])("asks, and names the line, when another device undid a save that %s", async (how) => {
    const app = await changeMilk(text);
    await saves[how](app);
    expect(app.note(day)).toBe(landed);
    const { next } = await startAfter(app, undoes);

    expect(next.writing().toast?.message).toBe(
      'Note may have changed. Retry saves "oat milk".',
    );
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(landed);
    expect(appFiles.files.size).toBe(0);
  });

  it("asks nothing when the app read that the save landed", async () => {
    const app = await changeMilk(text);
    await saves["landed and reported an error"](app);
    const { next } = await startAfter(app, undoes);

    expect(next.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  describe.each(["failed", "could not read the note", "never ran"])("whose save %s", (how) => {
    it.each([
      ["nothing changed", (note: string) => note],
      ["another device added a block of its own", addsTheirs],
      ["another device added a block with the old text", addsATwin],
      ["another device put the old text on top", addsATwinOnTop],
      ["another device edited the block below", (note: string) => note.replace("noon", "noon nap")],
      ["another device edited the block above", (note: string) => note.replace("early", "early up")],
    ])("lands on its own block when %s", async (_outside, outside) => {
      const app = await changeMilk(text);
      await saves[how](app);
      const { next } = await startAfter(app, outside);

      expect(next.note(day)).toBe(changed(outside(before)));
      expect(next.writing().toast).toBeNull();
      expect(appFiles.files.size).toBe(0);
    });

    it.each([
      ["moved the block to another time", retimes],
      ["moved it and added the old text", retimesAndAddsATwin],
    ])("asks when another device %s, and still asks once the old note is back", async (_outside, outside) => {
      const app = await changeMilk(text);
      await saves[how](app);
      const { next, theirs } = await startAfter(app, outside);
      expect(next.note(day)).toBe(theirs);
      expect(next.writing().toast?.message).toContain('"oat milk"');
      const restored = await startAfter(next, undoes);

      expect(restored.next.note(day)).toBe(before);
      expect(restored.next.writing().toast?.message).toContain('"oat milk"');
    });
  });
});

describe("a deletion the app closes on", () => {
  describe.each(Object.entries(saves))("whose save %s", (_how, save) => {
    it.each([
      ["nothing changed", (note: string) => note],
      ["another device undid it", undoes],
      ["another device added a block with the old text", addsATwin],
      ["another device reworded the block", rewords],
    ])("leaves the note as it is, and asks nothing, when %s", async (_outside, outside) => {
      const app = await changeMilk("");
      await save(app);
      expect(appFiles.files.size).toBe(0);
      const { next, theirs } = await startAfter(app, outside);

      expect(next.note(day)).toBe(theirs);
      expect(next.writing().toast).toBeNull();
    });
  });

  it.each([
    ["erased", ["oat milk", "oat", ""], before],
    ["erased part of the way", ["oat milk", "", "oa"], before.replace("milk", "oa")],
    ["erased and typed again", ["oat milk", "", "porridge"], before.replace("milk", "porridge")],
    ["erased and typed as it was", ["", "milk"], before],
  ])("keeps the text the field holds, and only that, once it is %s", async (_how, typed, after) => {
    const app = await changeMilk("milk!");
    for (const text of typed) {
      await app.step(() => app.writing().setText(text));
    }
    const next = await restartApp(app);

    expect(next.note(day)).toBe(after);
    expect(appFiles.files.size).toBe(0);
  });

  it("drops an edit that failed once its text is erased", async () => {
    const app = await changeMilk("oat milk");
    app.failWrites(day);
    await app.step(() => app.writing().close());
    expect(appFiles.files.size).toBe(1);
    await app.step(() => app.writing().setText(""));
    const next = await restartApp(app);

    expect(next.note(day)).toBe(before);
    expect(next.writing().toast).toBeNull();
  });
});

describe("a line that found its block gone", () => {
  it.each([
    ["at a start", async (app: JournalApp) => {
      app.failWrites(day);
      await app.step(() => app.writing().close());
      return (await startAfter(app, takesItOut)).next;
    }],
    ["at a save", async (app: JournalApp) => {
      app.outside(day, takesItOut(app.note(day)));
      await app.step(() => app.writing().close());
      return app;
    }],
  ])("%s still asks when the old text comes back", async (_when, meetsTheChange) => {
    const met = await meetsTheChange(await changeMilk("oat milk"));
    expect(met.writing().toast?.waits).toBe(true);
    const { next } = await startAfter(met, undoes);

    expect(next.note(day)).toBe(before);
    expect(next.writing().toast?.message).toContain('"oat milk"');
    await next.step(() => next.writing().toast?.retry());
    expect(next.note(day)).toBe(before.replace("milk", "oat milk"));
    expect(appFiles.files.size).toBe(0);
  });
});


it("keeps an edit that asks when you dismiss it", async () => {
  const app = await changeMilk("oat milk");
  await saves["landed as the app died"](app);
  const { next } = await startAfter(app, undoes);
  await next.step(() => next.writing().toast?.dismiss());

  expect(appFiles.files.size).toBe(1);
  expect(next.note(day)).toBe(before);
});

it("leaves an undone deletion alone when a later line saves in the same run", async () => {
  const app = await changeMilk("");
  app.failSilentlyAfterLanding();
  await app.step(() => app.writing().close());
  expect(app.writing().toast).toBeNull();
  app.outside(day, before);
  await app.step(() => app.writing().startMention());
  await app.step(() => app.writing().setText("tea"));
  await app.step(() => app.writing().close());

  expect(app.note(day)).toBe(`${before}\n22:00\n- tea\n`);
});

it.each([
  ["put the old block back beside it", (note: string) => note.replace("9:00\n", "9:00\n- milk\n\n9:00\n")],
  ["moved it down and put the old block back", () => `${before}\n9:00\n- milk\n- honey\n`],
])("adds a bullet once when another device %s", async (_how, outside) => {
  const app = await changeMilk("milk\nhoney");
  await saves["landed as the app died"](app);
  const { next, theirs } = await startAfter(app, outside);

  expect(next.note(day)).toBe(theirs);
  expect(next.writing().toast).toBeNull();
  expect(appFiles.files.size).toBe(0);
});

it("asks nothing on a first save that waited its turn while the blocks around it changed", async () => {
  const app = await startApp({ [dailyPath(day)]: before });
  await app.step(() => app.writing().startMention());
  await app.step(() => app.writing().setText("tea"));
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await app.act(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.act(() => app.writing().setText("oat milk"));
  await app.act(() => app.writing().close());
  const theirs = before.replace("early", "early walk").replace("noon", "noon nap");
  app.outside(day, theirs);
  await writes.next("fails");
  await writes.release();
  await app.settle();

  expect(app.note(day)).toContain(theirs.replace("milk", "oat milk"));
});

it("names the day of a line it asks about on a later day", async () => {
  const app = await changeMilk("oat milk");
  const next = await restartApp(app, {
    at: "2026-12-26T08:00:00",
    change: (notes) => ({ ...notes, [dailyPath(day)]: before.replace("early", "walk").replace("noon", "nap") }),
  });

  expect(next.writing().toast?.message).toBe(
    'Note may have changed. Retry saves "oat milk" for Friday 25.',
  );
});

it("asks nothing about a line whose neighbour only this app changed", async () => {
  const app = await startApp({ [dailyPath(day)]: before });
  app.failWrites(day);
  await app.step(() => app.writing().edit(app.page().blocks, 2, 0));
  await app.step(() => app.writing().setText(""));
  await app.step(() => app.writing().close());
  app.failSilentlyAfterLanding();
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText("oat milk"));
  await app.step(() => app.writing().close());
  const started = await restartApp(app);

  expect(started.writing().toast).toBeNull();
  expect(started.note(day)).toBe("8:00\n- early\n\n9:00\n- oat milk\n");
});

describe("a waiting edit of a block the note holds twice", () => {
  const twice = addsATwin(before);

  async function editBesideAWaitingTwin(fails: (app: JournalApp) => void) {
    const app = await startApp({ [dailyPath(day)]: twice });
    app.failWrites(day, 2);
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText("oat milk"));
    await app.step(() => app.writing().close());
    fails(app);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("early up"));
    await app.step(() => app.writing().close());
    return app;
  }
  const bothEdits = twice.replace("early", "early up").replace("milk", "oat milk");

  it("asks nothing after this app edits the block above", async () => {
    const app = await editBesideAWaitingTwin(() => undefined);

    expect(app.note(day)).toBe(bothEdits);
    expect(app.writing().toast).toBeNull();
  });

  it("asks nothing at the next start when that save landed and reported an error", async () => {
    const app = await editBesideAWaitingTwin((open) => open.failSilentlyAfterLanding());
    const next = await restartApp(app);

    expect(next.note(day)).toBe(bothEdits);
    expect(next.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });
});

it.each([
  ["", "8:00\n- early\n\n12:00\n- noon\n"],
  ["porridge", before.replace("milk", "porridge")],
])("saves %j typed over an edit that landed and reported an error", async (text, noteAfter) => {
  const app = await changeMilk("oat milk");
  app.failSilentlyAfterLanding();
  await app.step(() => app.writing().close());
  app.failReads(1);
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText(text));
  await app.step(() => app.writing().close());
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toBe(noteAfter);
  expect(appFiles.files.size).toBe(0);
});

it("asks in the same run when a later save sends a failed deletion again", async () => {
  const app = await changeMilk("");
  app.failWrites(day);
  await app.step(() => app.writing().close());
  const theirs = addsATwin(before.replace("- milk", "- milk\n- theirs"));
  app.outside(day, theirs);
  await app.step(() => app.writing().startMention());
  await app.step(() => app.writing().setText("tea"));
  await app.step(() => app.writing().close());

  expect(app.note(day)).toBe(`${theirs}\n22:00\n- tea\n`);
  expect(app.writing().toast?.waits).toBe(true);
});

it("asks in the same run when another device undid a deletion the app could not read back", async () => {
  const app = await changeMilk("");
  app.failSilentlyAfterLanding();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  const readsWork = app.failReads(99);
  await writes.next("lands");
  await writes.release();
  await app.settle();
  readsWork();
  app.outside(day, before);
  await app.step(() => app.writing().startMention());
  await app.step(() => app.writing().setText("tea"));
  await app.step(() => app.writing().close());

  expect(app.note(day)).toBe(`${before}\n22:00\n- tea\n`);
  expect(app.writing().toast?.waits).toBe(true);
  await app.step(() => app.writing().toast?.retry());
  expect(app.note(day)).toBe("8:00\n- early\n\n12:00\n- noon\n\n22:00\n- tea\n");
});

it("asks before it puts text typed over a deletion that landed in a block of its own", async () => {
  const app = await changeMilk("");
  app.dieAfterLanding();
  const writes = app.holdWrites();
  await app.act(() => app.writing().save(""));
  await app.act(() => app.writing().setText("porridge"));
  await writes.next("lands");
  await app.settle();
  expect(app.note(day)).toBe("8:00\n- early\n\n12:00\n- noon\n");
  const next = await restartApp(app);
  expect(next.writing().toast?.message).toContain("Retry");
  await next.step(() => next.writing().toast?.retry());

  expect(next.note(day)).toBe("8:00\n- early\n\n12:00\n- noon\n\n9:00\n- porridge\n");
  expect(appFiles.files.size).toBe(0);
});
