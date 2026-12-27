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
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";
import { restartApp, startApp, type JournalApp } from "@/testing/journal-app";
import { installKillableDisk, restoreDisk } from "@/lib/vault/killable-device";

const day = "2026-12-25";
const before = "8:00\n- early\n\n9:00\n- milk\n\n12:00\n- noon\n";
const gone = "8:00\n- early\n\n12:00\n- noon\n";
const twice = "8:00\n- early\n\n9:00\n- milk\n\n9:00\n- milk\n\n12:00\n- noon\n";
const theirs = "\n23:00\n- theirs\n";
const changed = "Your note changed in another app. Retry saves this line to the new version.";
const stillHolds = 'Your note changed in another app. It still holds "milk". Delete it by hand.';

beforeEach(() => {
  installKillableDisk();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T22:00:20`));
});

afterEach(() => {
  vi.useRealTimers();
  restoreDisk();
});

async function erase(note = before, block = 1) {
  const app = await startApp({ [dailyPath(day)]: note });
  await app.step(() => app.writing().edit(app.page().blocks, block, 0));
  await app.step(() => app.writing().setText(""));
  return app;
}

async function saveAnotherLine(app: JournalApp) {
  await app.step(() => app.writing().startMention());
  await app.step(() => app.writing().setText("tea"));
  await app.step(() => app.writing().close());
}

const tea = "\n22:00\n- tea\n";
const message = (app: JournalApp) => app.writing().toast?.message;

describe("a wait that ends when the note holds what was asked", () => {
  const moved = before.replace("9:00", "9:30") + theirs;

  async function eraseMoved(note = before, text = "") {
    const app = await startApp({ [dailyPath(day)]: note });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(text));
    app.outside(day, note.replace("9:00", "9:30") + theirs);
    await app.step(() => app.writing().close());
    return app;
  }

  const readsAgain: [string, (app: JournalApp) => Promise<void>][] = [
    ["the app resumes", (app) => app.resume()],
    ["the page is pulled down", (app) => app.refresh()],
    ["another line saves on a Retry", async (app) => {
      await saveAnotherLine(app);
      expect(message(app)).toBe(changed);
      await app.step(() => app.writing().toast?.retry());
      expect(app.note(day)).toContain("- tea");
    }],
  ];

  it.each(readsAgain)("goes once the operator deleted the line in another app and %s", async (_how, readAgain) => {
    const app = await eraseMoved();
    expect(message(app)).toBe(stillHolds);
    app.outside(day, gone + theirs);
    await readAgain(app);

    expect(app.writing().toast).toBeNull();
    expect(app.note(day).startsWith(gone + theirs)).toBe(true);
    expect(app.drawn().join()).not.toContain("milk");
    expect(appFiles.files.size).toBe(0);
  });

  it.each([
    ["at its old time", before + theirs],
    ["at a new time", moved],
  ])("goes when another app's line stays in the block %s", async (_when, note) => {
    const app = await erase();
    app.outside(day, note.replace("- milk", "- milk\n- honey"));
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    app.outside(day, note.replace("- milk", "- honey"));
    await app.resume();

    expect(app.writing().toast).toBeNull();
  });

  it("goes for one line of a block, and leaves nothing on disk", async () => {
    const pair = before.replace("- milk", "- milk\n- bread");
    const app = await eraseMoved(pair, "bread");
    expect(message(app)).toBe(stillHolds);
    expect(appFiles.files.size).toBe(1);
    app.outside(day, moved.replace("- milk", "- bread"));
    await app.resume();

    expect(app.writing().toast).toBeNull();
    expect(app.drawn()).toEqual(["8:00 / early", "9:30 / bread", "12:00 / noon", "23:00 / theirs"]);
    expect(appFiles.files.size).toBe(0);
  });

  it("names the next deleted line once the first is gone", async () => {
    const pair = before.replace("- milk", "- milk\n- bread");
    const app = await eraseMoved(pair);
    expect(message(app)).toBe(stillHolds);
    app.outside(day, moved.replace("- milk", "- bread"));
    await app.resume();

    expect(message(app)).toBe(stillHolds.replace("milk", "bread"));
  });

  it.each(readsAgain.slice(0, 2))("goes for a line of the day before once %s", async (_how, readAgain) => {
    const app = await eraseMoved();
    vi.setSystemTime(new Date("2026-12-26T08:00:00"));
    await app.resume();
    expect(message(app)).toContain("Your note for Friday 25 changed in another app. It still holds");
    app.outside(day, gone + theirs);
    await readAgain(app);

    expect(app.writing().toast).toBeNull();
  });

  const triesAgain: [string, string, (app: JournalApp) => Promise<void>][] = [
    ["the day turns", "Couldn't save the line for Friday 25.", (app) => {
      vi.setSystemTime(new Date("2026-12-26T00:01:00"));
      return app.act(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
    }],
    ["the operator taps Retry", "Couldn't save the line.", (app) => app.act(() => app.writing().toast?.retry())],
  ];

  it.each(triesAgain)("writes nothing more when %s and the write fails again", async (_how, words, tryAgain) => {
    const app = await startApp({ [dailyPath(day)]: before });
    app.failWrites(day);
    await app.step(() => app.writing().startMention());
    await app.step(() => app.writing().setText("late"));
    await app.step(() => app.writing().close());
    expect(message(app)).toContain("Couldn't save the line.");
    const writes = app.holdWrites();
    await tryAgain(app);
    await writes.next("fails");
    await writes.release();
    await app.settle();

    expect(app.note(day)).toBe(before);
    expect(message(app)).toContain(words);
    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(`${before}\n22:00\n- late\n`);
  });

  it("goes when the operator writes the failed edit in another app", async () => {
    const app = await startApp({ [dailyPath(day)]: before });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText("oat milk"));
    app.failWrites(day);
    await app.step(() => app.writing().close());
    expect(app.writing().toast?.waits).toBe(true);
    app.outside(day, before.replace("milk", "oat milk"));
    await app.resume();

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(before.replace("milk", "oat milk"));
    expect(appFiles.files.size).toBe(0);
  });

  it("stays through a read that fails, and goes at the next one", async () => {
    const app = await eraseMoved();
    app.outside(day, gone + theirs);
    const readsWork = app.failReads(99);
    await app.resume();
    expect(message(app)).toBe(stillHolds);
    readsWork();
    await app.resume();

    expect(app.writing().toast).toBeNull();
  });

  it.each([
    ["half the note", "8:00\n- early\n"],
    ["an empty note", ""],
  ])("stays when one read gives %s", async (_what, torn) => {
    const app = await eraseMoved();
    app.nextReads(torn);
    await app.resume();
    expect(app.writing().toast?.waits).toBe(true);
    await app.resume();

    expect(message(app)).toBe(stillHolds);
    expect(app.note(day)).toBe(moved);
  });

  it("stays while the note is missing, and names the line once it is back", async () => {
    const app = await eraseMoved();
    app.nextReads("", "", "", "");
    await app.resume();
    expect(app.writing().toast?.waits).toBe(true);
    await app.resume();
    await app.resume();
    await app.resume();
    await app.resume();

    expect(message(app)).toBe(stillHolds);
  });

  it("goes when the deleted line was the whole note", async () => {
    const only = "9:00\n- milk\n";
    const app = await startApp({ [dailyPath(day)]: only });
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText(""));
    app.outside(day, only.replace("9:00", "9:30") + theirs);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    app.outside(day, "");
    await app.resume();

    expect(app.writing().toast).toBeNull();
  });

  it("stays when the read after a refused save gives half the note", async () => {
    const app = await erase();
    app.outside(day, moved);
    app.nextReads(moved, moved, gone, gone);
    await app.step(() => app.writing().close());

    expect(message(app)).toBe(stillHolds);
    expect(app.note(day)).toBe(moved);
  });

  it("stays when the read that confirms it fails", async () => {
    const app = await eraseMoved();
    app.outside(day, gone + theirs);
    app.nextReads(gone + theirs, new Error("no answer"));
    await app.resume();
    expect(app.writing().toast?.waits).toBe(true);
    await app.resume();

    expect(app.writing().toast).toBeNull();
  });


  it("stays for an edit the note does not hold", async () => {
    const app = await eraseMoved(before, "oat milk");
    await app.resume();
    expect(message(app)).toBe(changed);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toContain("- oat milk");
  });

  it("does not end while the field holds new text", async () => {
    const app = await eraseMoved();
    await app.step(() => app.writing().setText("porridge"));
    app.outside(day, gone + theirs);
    await app.resume();
    expect(app.writing().toast?.waits).toBe(true);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`${gone}${theirs}\n9:00\n- porridge\n`);
  });

});

describe("Dismiss on a line to delete by hand", () => {
  const pair = before.replace("- milk", "- milk\n- bread");
  const outside = pair.replace("9:00", "9:30") + theirs;

  async function leaveOneLineToDelete() {
    const app = await startApp({ [dailyPath(day)]: pair });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText("bread"));
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().startMention());
    expect(app.drawn()).toContain("9:00 / bread");
    return app;
  }

  it("takes the waiting line off the page and off the disk", async () => {
    const app = await leaveOneLineToDelete();
    await app.refresh();
    app.failWrites(day);
    await app.step(() => app.writing().setText("tea"));
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(`${stillHolds} 1 more waits.`);
    await app.step(() => app.writing().toast?.dismiss());

    expect(app.writing().toast).toBeNull();
    expect(app.drawn()).toEqual(["8:00 / early", "9:30 / milk / bread", "12:00 / noon", "23:00 / theirs"]);
    expect(appFiles.files.size).toBe(1);
    await saveAnotherLine(app);
    expect(app.writing().toast).toBeNull();
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText(""));
    app.outside(day, `${app.note(day).replace("8:00", "8:30")}${theirs}`);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds.replace("milk", "early"));
  });
});

const reworded = (to: string, from = "milk") =>
  `"${from}" was changed to "${to}" on another device, so it is still there.`;

describe("a deleted line that another app reworded", () => {
  const inPlace = before.replace("- milk", "- oat milk");
  const pair = before.replace("- milk", "- milk\n- honey");

  async function eraseMilk(note: string, text: string) {
    const app = await startApp({ [dailyPath(day)]: note });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(text));
    return app;
  }

  async function isToldOnce(app: JournalApp, note: string, told: string) {
    expect(message(app)).toBe(told);
    expect(app.writing().toast?.waits).toBe(false);
    expect(app.writing().editor).toBeNull();
    expect(app.note(day)).toBe(note);
    expect(appFiles.files.size).toBe(0);
    await app.resume();
    expect(message(app)).toBe(told);
    await app.step(() => app.writing().toast?.dismiss());
    expect(app.writing().toast).toBeNull();
    await app.resume();
    await saveAnotherLine(app);

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(note + tea);
  }

  const rewordings: [string, string, string][] = [
    ["put a word before it", inPlace, "oat milk"],
    ["put a word after it", before.replace("- milk", "- milk 2L"), "milk 2L"],
    ["put two other lines in its place", before.replace("- milk", "- rice\n- banana"), "rice"],
    ["reworded it and added a block", inPlace + theirs, "oat milk"],
    ["reworded it and moved it to another time", inPlace.replace("9:00", "9:30"), "oat milk"],
    ["reworded it into the block above", gone.replace("- early", "- early\n- oat milk"), "oat milk"],
  ];

  it.each(rewordings)("is told once when another app %s", async (_how, outside, to) => {
    const app = await eraseMilk(before, "");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded(to));
  });

  it.each(rewordings)("is told once when the page already shows that another app %s", async (_how, outside, to) => {
    const app = await eraseMilk(before, "");
    app.outside(day, outside);
    await app.resume();
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded(to));
  });

  it.each([
    ["in place", pair.replace("- milk", "- oat milk")],
    ["below the line that stays", pair.replace("- milk\n- honey", "- honey\n- oat milk")],
    ["in place, beside a new block", pair.replace("- milk", "- oat milk") + theirs],
  ])("is told once for one line of a block, reworded %s", async (_where, outside) => {
    const app = await eraseMilk(pair, "honey");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded("oat milk"));
  });

  it.each([
    ["the first", "- oat milk", "oat milk", "milk"],
    ["the second", "- raw honey", "raw honey", "honey"],
    ["one, into other words", "- jam", "jam", "milk"],
  ])("is told once when another app reworded %s of two erased lines and deleted the other", async (_which, line, to, from) => {
    const outside = before.replace("- milk", line);
    const app = await eraseMilk(pair, "");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded(to, from));
  });

  it("is told when the save of the other erased line lands and still reports an error", async () => {
    const app = await eraseMilk(pair, "");
    app.outside(day, pair.replace("- milk", "- oat milk"));
    await app.resume();
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());

    await isToldOnce(app, inPlace, reworded("oat milk"));
  });

  it("is told when a line beside it at its time went too", async () => {
    const twoAtNine = before.replace("- milk", "- milk\n\n9:00\n- rice");
    const outside = inPlace + theirs;
    const app = await eraseMilk(twoAtNine, "");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded("oat milk"));
  });

  it("is told for one of two equal lines", async () => {
    const twins = before.replace("- milk", "- milk\n- milk");
    const outside = twins.replace("- milk\n- milk", "- milk\n- oat milk");
    const app = await eraseMilk(twins, "milk");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded("oat milk"));
  });

  it("is told beside another change to the block, which saves", async () => {
    const app = await eraseMilk(pair, "honey\nbread");
    app.outside(day, pair.replace("- milk", "- oat milk"));
    await app.resume();
    await app.step(() => app.writing().close());

    await isToldOnce(app, pair.replace("- milk\n- honey", "- oat milk\n- honey\n- bread"), reworded("oat milk"));
  });

  it("is told for each line, one at a time", async () => {
    const outside = pair.replace("- milk\n- honey", "- oat milk\n- raw honey");
    const app = await eraseMilk(pair, "");
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(reworded("oat milk"));
    await app.step(() => app.writing().toast?.dismiss());

    await isToldOnce(app, outside, reworded("raw honey", "honey"));
  });

  it.each([
    ["the app reads the note again", (app: JournalApp) => app.resume()],
    ["the operator taps Retry", (app: JournalApp) => app.step(() => app.writing().toast?.retry())],
  ])("is told after a save that failed, once %s", async (_how, readAgain) => {
    const app = await eraseMilk(before, "");
    app.failWrites(day);
    await app.step(() => app.writing().close());
    expect(app.writing().toast?.waits).toBe(true);
    app.outside(day, inPlace);
    await readAgain(app);

    expect(message(app)).toBe(reworded("oat milk"));
    expect(app.note(day)).toBe(inPlace);
  });

  it("is told when another app first moved the line and then reworded it", async () => {
    const moved = before.replace("9:00", "9:30") + theirs;
    const app = await eraseMilk(before, "");
    app.outside(day, moved);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    app.outside(day, moved.replace("- milk", "- oat milk"));
    await app.resume();

    await isToldOnce(app, moved.replace("- milk", "- oat milk"), reworded("oat milk"));
  });

  it("is told once the note reads again, for a part erase whose save failed", async () => {
    const app = await eraseMilk(pair, "honey");
    const writes = app.holdWrites();
    await app.act(() => app.writing().close());
    await waitFor(() => expect(writes.waiting()).toBe(1));
    const readsWork = app.failReads(99);
    await writes.next("fails");
    await writes.release();
    await app.settle();
    expect(app.writing().toast?.waits).toBe(true);
    app.outside(day, pair.replace("- milk", "- oat milk"));
    readsWork();
    await app.resume();

    await isToldOnce(app, pair.replace("- milk", "- oat milk"), reworded("oat milk"));
  });

  it("is told where the app last saw the line, after another line's save read an empty note", async () => {
    const moved = before.replace("9:00", "9:30") + theirs;
    const app = await eraseMilk(before, "");
    app.outside(day, moved);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    app.outside(day, "");
    vi.setSystemTime(new Date("2026-12-26T08:00:00"));
    await app.resume();
    await saveAnotherLine(app);
    expect(app.writing().toast?.waits).toBe(true);
    app.outside(day, moved.replace("- milk", "- jam"));
    await app.resume();

    expect(message(app)).toBe(`On Friday 25, ${reworded("jam")}`);
  });

  it("names the day of an earlier line", async () => {
    const app = await eraseMilk(before, "");
    app.failWrites(day);
    await app.step(() => app.writing().close());
    vi.setSystemTime(new Date("2026-12-26T08:00:00"));
    app.failWrites(day);
    await app.resume();
    app.outside(day, inPlace);
    await app.resume();

    expect(message(app)).toBe(`On Friday 25, ${reworded("oat milk")}`);
  });

  it("shows before a line that waits, which stays after Dismiss", async () => {
    const app = await eraseMilk(before, "");
    app.outside(day, inPlace);
    await app.step(() => app.writing().close());
    app.failWrites(day, 9);
    await app.step(() => app.writing().startMention());
    await app.step(() => app.writing().setText("tea"));
    await app.step(() => app.writing().close());
    expect(app.writing().toast?.waits).toBe(true);
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText(""));
    app.outside(day, inPlace.replace("early", "early walk"));
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(reworded("early walk", "early"));
    await app.step(() => app.writing().toast?.dismiss());

    expect(app.writing().toast?.waits).toBe(true);
  });

  it("is told once when another app moved the line and cut a word from it", async () => {
    const outside = before.replace("9:00", "9:30");
    const app = await eraseMilk(inPlace, "");
    app.outside(day, outside + theirs);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside + theirs, reworded("milk", "oat milk"));
  });

  it("is told once when the operator erased two equal lines", async () => {
    const app = await eraseMilk(before.replace("- milk", "- milk\n- milk"), "");
    app.outside(day, inPlace);
    await app.step(() => app.writing().close());

    await isToldOnce(app, inPlace, reworded("oat milk"));
  });

  it("is told beside another block that holds the same line", async () => {
    const start = before.replace("early", "milk");
    const moved = start.replace("9:00", "9:30") + theirs;
    const app = await eraseMilk(start, "");
    app.outside(day, moved);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    const outside = moved.replace("9:30\n- milk", "9:30\n- jam");
    app.outside(day, outside);
    await app.resume();

    await isToldOnce(app, outside, reworded("jam"));
  });

  it("is told once when one new line shares words with two erased lines", async () => {
    const outside = before.replace("- milk", "- rye oat milk");
    const app = await eraseMilk(before.replace("- milk", "- milk\n- oat milk"), "");
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    await isToldOnce(app, outside, reworded("rye oat milk"));
  });

  it("names the line as the operator last wrote it", async () => {
    const app = await eraseMilk(before, "bread");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(""));
    app.outside(day, before.replace("- milk", "- rye bread"));
    await app.step(() => app.writing().close());

    expect(message(app)).toBe(reworded("rye bread", "bread"));
  });

  it("is told about lines that a Retry wrote as a new block, then erased", async () => {
    const app = await eraseMilk(pair, "bread\nhoney");
    app.outside(day, gone);
    await app.step(() => app.writing().close());
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(`${gone}\n9:00\n- bread\n- honey\n`);
    expect(app.writing().editor?.text).toBe("bread\nhoney");
    await app.step(() => app.writing().setText(""));
    const outside = `${gone}\n9:00\n- rye bread\n- honey\n\n9:00\n- theirs\n`;
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    app.outside(day, outside.replace("- honey\n", ""));
    await app.resume();

    expect(message(app)).toBe(reworded("rye bread", "bread"));
  });

  it("is not told about a food line that another app gave its tag", async () => {
    const start = "9:00\n- [[Rice]]\n- honey\n";
    const app = await startApp({ [dailyPath(day)]: start }, (name) => name === "Rice");
    await app.step(() => app.writing().edit(app.page().blocks, 0, 0));
    await app.step(() => app.writing().setText("[[Rice]]"));
    app.outside(day, "9:00\n- [[Rice]] #food\n");
    await app.resume();
    await app.step(() => app.writing().close());

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe("9:00\n- [[Rice]] #food\n");
  });

  it("is not told when another app wrote what the operator asked for", async () => {
    const outside = before.replace("- milk", "- bread");
    const app = await eraseMilk(pair, "bread");
    app.outside(day, outside);
    await app.resume();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().toast?.retry());

    expect(app.writing().toast).toBeNull();
  });

  it("is not told about a line the operator typed in the same save", async () => {
    const app = await eraseMilk(pair, "honey\nbread");
    app.failSilentlyAfterLanding();
    await app.step(() => app.writing().close());
    await app.resume();

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(pair.replace("- milk\n- honey", "- honey\n- bread"));
  });

  it("is not told when the line went and another app's line stays beside it", async () => {
    const app = await eraseMilk(before, "");
    app.outside(day, before.replace("- milk", "- milk\n- oat milk"));
    await app.resume();
    await app.step(() => app.writing().close());

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(inPlace);
  });

  it("is not told for a new order of two lines", async () => {
    const app = await eraseMilk(pair, "honey\nmilk");
    app.outside(day, pair.replace("- milk", "- oat milk"));
    await app.resume();
    await app.step(() => app.writing().close());

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(before.replace("- milk", "- oat milk\n- honey\n- milk"));
  });

  it("is not told about the operator's own edit that landed unseen", async () => {
    const app = await eraseMilk(before, "oat milk");
    const writes = app.holdWrites();
    await app.act(() => app.writing().close());
    await waitFor(() => expect(writes.waiting()).toBe(1));
    const readsWork = app.failReads(99);
    app.outside(day, inPlace);
    await writes.next("fails");
    await writes.release();
    await app.settle();
    await app.step(() => app.writing().setText(""));
    readsWork();
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(gone);
    expect(app.writing().toast).toBeNull();
  });

  it("is not told for an edit, which keeps both lines", async () => {
    const app = await eraseMilk(before, "bread");
    app.outside(day, inPlace);
    await app.resume();
    await app.step(() => app.writing().close());

    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(before.replace("- milk", "- bread\n- oat milk"));
  });
});

describe("the field of a deletion that another app already made", () => {
  it.each([
    ["the block", before, "", gone],
    ["the block, and added another", before, "", gone + theirs],
    ["one line of the block", before.replace("- milk", "- milk\n- honey"), "honey", before.replace("- milk", "- honey")],
  ])("closes when another app deleted %s", async (_what, note, text, outside) => {
    const app = await erase(note);
    await app.step(() => app.writing().setText(text));
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    expect(app.writing().editor).toBeNull();
    expect(app.writing().toast).toBeNull();
    expect(app.note(day)).toBe(outside);
  });

  it("stays open when the operator typed in it after the close", async () => {
    const pair = before.replace("- milk", "- milk\n- honey");
    const app = await erase(pair);
    await app.step(() => app.writing().setText("honey"));
    app.outside(day, pair.replace("9:00", "9:30") + theirs);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    await app.step(() => app.writing().setText("honey\n"));
    app.outside(day, pair.replace("9:00\n- milk", "9:30") + theirs);
    await app.resume();

    expect(app.writing().toast).toBeNull();
    expect(app.writing().editor?.text).toBe("honey\n");
  });

  it("closes when the operator deletes the line by hand", async () => {
    const app = await erase();
    app.outside(day, before.replace("9:00", "9:30") + theirs);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    app.outside(day, gone + theirs);
    await app.resume();

    expect(app.writing().editor).toBeNull();
  });
});

it("ends the wait of each of two earlier days once the operator deletes both lines by hand", async () => {
  const next = "2026-12-26";
  const moved = (note: string) => note.replace("9:00", "9:30") + theirs;
  const app = await startApp({ [dailyPath(day)]: before, [dailyPath(next)]: before });
  for (const now of [day, next]) {
    vi.setSystemTime(new Date(`${now}T22:00:20`));
    await app.resume();
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(""));
    app.outside(now, moved(before));
    await app.step(() => app.writing().close());
  }
  vi.setSystemTime(new Date("2026-12-27T08:00:00"));
  await app.resume();
  expect(message(app)).toContain("1 more waits.");
  app.outside(day, gone + theirs);
  app.outside(next, gone + theirs);
  await app.resume();

  expect(app.writing().toast).toBeNull();
});

describe("a deletion the save refused", () => {
  const holdsMilk: [string, string, string][] = [
    ["added a line to the block and a block", before, before.replace("- milk", "- milk\n- honey") + theirs],
    ["moved the block to another time and place", before, `${gone}\n12:30\n- milk\n`],
    ["moved the block to another time and added a block", before, before.replace("9:00", "9:30") + theirs],
    ["changed two lines beside twins", twice, twice.replace("early", "early walk") + theirs],
    ["added a block at the same time", before, before.replace("- milk", "- milk\n- honey").replace("\n12:00", "\n9:00\n- bread\n\n12:00")],
  ];

  const holdsNoMilk: [string, string, string][] = [
    ["deleted the block and changed two others", before, gone.replace("early", "early walk") + theirs],
    ["deleted one of two blocks at its time", before.replace("milk", "milk\n\n9:00\n- rice"), gone.replace("early", "early walk\n\n9:00\n- rice") + theirs],
    ["deleted the block and reworded the two beside it", before, gone.replace("early", "early walk").replace("noon", "noon nap")],
    ["deleted the block beside a line that shares its word", before.replace("early", "milk tea"), gone.replace("early", "milk tea\n- jam") + theirs],
  ];


  it.each(holdsNoMilk)("shows no toast when another app %s", async (_how, note, outside) => {
    const app = await erase(note);
    app.outside(day, outside);
    await app.step(() => app.writing().close());

    expect(app.note(day)).toBe(outside);
    expect(app.writing().toast).toBeNull();
  });

  it.each(holdsMilk)("names the line before and after a Retry when another app %s", async (_how, note, outside) => {
    const app = await erase(note);
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    expect(message(app)).toBe(stillHolds);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(outside);
    expect(message(app)).toBe(stillHolds);
    expect(app.writing().toast?.waits).toBe(true);
  });

  it.each(holdsMilk)("still names the line after a later save when another app %s", async (_how, note, outside) => {
    const app = await erase(note);
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    await saveAnotherLine(app);

    expect(app.note(day)).toBe(outside + tea);
    expect(message(app)).toBe(stillHolds);
  });


  it("is over once the operator dismisses the line to delete by hand", async () => {
    const outside = `${gone}\n14:00\n- milk\n`;
    const app = await erase();
    app.failWrites(day);
    await app.step(() => app.writing().close());
    app.outside(day, outside);
    await app.step(() => app.writing().toast?.retry());
    expect(message(app)).toBe(stillHolds);
    await app.step(() => app.writing().toast?.dismiss());
    await saveAnotherLine(app);

    expect(app.note(day)).toBe(outside + tea);
    expect(app.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  it("keeps text typed into the line before the operator dismisses the toast", async () => {
    const outside = before.replace("9:00", "9:30") + theirs;
    const app = await erase();
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().toast?.retry());
    expect(message(app)).toBe(stillHolds);
    await app.step(() => app.writing().setText("porridge"));
    await app.step(() => app.writing().toast?.dismiss());
    const next = await restartApp(app);
    await next.step(() => next.writing().toast?.retry());

    expect(next.note(day)).toBe(`${outside}\n9:00\n- porridge\n`);
  });


  it("is over once the line is deleted by hand", async () => {
    const outside = before.replace("- milk", "- milk\n- honey") + theirs;
    const app = await erase();
    app.outside(day, outside);
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().toast?.retry());
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText("honey"));
    await app.step(() => app.writing().close());

    expect(app.note(day)).toBe(outside.replace("- milk\n", ""));
    expect(app.writing().toast).toBeNull();
  });
});

it.each([
  ["Retry", (app: JournalApp) => app.step(() => app.writing().toast?.retry()), ""],
  ["a later save", saveAnotherLine, tea],
])("names the line %s could not delete after a save that failed", async (_how, sendAgain, added) => {
  const outside = before.replace("- milk", "- milk\n- honey").replace("\n12:00", "\n9:00\n- bread\n\n12:00");
  const app = await erase();
  app.failWrites(day);
  await app.step(() => app.writing().close());
  app.outside(day, outside);
  await sendAgain(app);

  expect(app.note(day)).toBe(outside + added);
  expect(message(app)).toBe(stillHolds);
});

it("does not take a failed deletion for done when the note changed before the app read it", async () => {
  const outside = before.replace("9:00\n- milk", "9:30\n- milk") + theirs;
  const app = await erase();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await waitFor(() => expect(writes.waiting()).toBe(1));
  app.outside(day, outside);
  await writes.next("fails");
  await writes.release();
  await app.settle();
  expect(app.writing().toast?.waits).toBe(true);
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toBe(outside);
  expect(message(app)).toBe(stillHolds);
});

it.each([
  ["waits when another app moved its line into the block above", gone.replace("- early", "- early\n- milk"), "Couldn't save the line. disk full"],
  ["says so when another app reworded the block", before.replace("- milk", "- milk 2L") + theirs, reworded("milk 2L")],
])("a deletion whose save fails %s meanwhile", async (_how, outside, told) => {
  const app = await erase();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await waitFor(() => expect(writes.waiting()).toBe(1));
  app.outside(day, outside);
  await writes.next("fails");
  await writes.release();
  await app.settle();

  expect(app.note(day)).toBe(outside);
  expect(message(app)).toBe(told);
});

describe("a Retry of an edit whose block another app moved", () => {
  const moved = (note: string) => note.replace("9:00", "9:30") + theirs;
  async function retryMoved(note: string, text: string, isFood?: (name: string) => boolean) {
    const app = await startApp({ [dailyPath(day)]: note }, isFood);
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(text));
    app.outside(day, moved(note));
    await app.step(() => app.writing().close());
    await app.step(() => app.writing().toast?.retry());
    return app;
  }

  it("keeps a second copy the operator typed", async () => {
    const app = await retryMoved(before, "milk\nmilk");
    expect(app.note(day)).toBe(`${moved(before)}\n9:00\n- milk\n- milk\n`);
  });

  it("keeps the new order of two lines", async () => {
    const app = await retryMoved(before.replace("- milk", "- milk\n- eggs"), "eggs\nmilk");
    expect(app.note(day)).toContain("\n9:00\n- eggs\n- milk\n");
  });

  it("names the copy it could not delete beside the one that stays", async () => {
    const note = before.replace("- milk", "- milk\n- milk");
    const app = await retryMoved(note, "milk");
    expect(app.note(day)).toBe(moved(note));
    expect(message(app)).toBe(stillHolds);
  });

  it("knows a food line that gets its tag at the save", async () => {
    const note = before.replace("- milk", "- [[Oats]]\n- milk");
    const app = await retryMoved(note, "[[Oats]]", (name) => name === "Oats");
    expect(app.note(day)).toBe(moved(note));
    expect(message(app)).toBe(stillHolds);
  });
});

it("names the line when another app moved the block before the first save", async () => {
  const outside = before.replace("9:00", "9:30") + theirs;
  const app = await erase();
  app.outside(day, outside);
  await app.refresh();
  await app.step(() => app.writing().close());

  expect(app.note(day)).toBe(outside);
  expect(message(app)).toBe(stillHolds);
});

describe("text typed back over a deletion that landed and reported an error", () => {
  async function eraseUnread() {
    const app = await erase();
    app.failSilentlyAfterLanding();
    const writes = app.holdWrites();
    await app.act(() => app.writing().close());
    const readsWork = app.failReads(99);
    await writes.next("lands");
    await writes.release();
    await app.settle();
    expect(app.note(day)).toBe(gone);
    await app.step(() => app.writing().setText("milk"));
    return { app, readsWork };
  }
  const milkOnce = `${gone}\n9:00\n- milk\n`;

  it.each(["save", "close"] as const)("waits under a toast after a %s, and Retry puts it back once", async (how) => {
    const { app, readsWork } = await eraseUnread();
    await app.step(() => app.writing()[how]("milk"));
    expect(app.note(day)).toBe(gone);
    expect(app.writing().toast?.waits).toBe(true);
    expect(appFiles.files.size).toBe(1);

    readsWork();
    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(milkOnce);
    expect(app.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  it.each(["save", "close"] as const)("waits under a toast after a %s once the note reads again", async (how) => {
    const { app, readsWork } = await eraseUnread();
    readsWork();
    await app.step(() => app.writing()[how]("milk"));
    expect(app.note(day)).toBe(gone);
    expect(message(app)).toBe(changed);
    await app.step(() => app.writing().close());
    expect(app.drawn()).toEqual(["8:00 / early", "12:00 / noon", "9:00 / milk"]);

    await app.step(() => app.writing().toast?.retry());
    expect(app.note(day)).toBe(milkOnce);
    expect(app.writing().toast).toBeNull();
  });

  it("waits under a toast at the next start when the app dies first", async () => {
    const { app } = await eraseUnread();
    expect(appFiles.files.size).toBe(1);
    const next = await restartApp(app);
    expect(next.note(day)).toBe(gone);
    expect(next.writing().toast?.waits).toBe(true);
    await next.step(() => next.writing().toast?.retry());

    expect(next.note(day)).toBe(milkOnce);
    expect(appFiles.files.size).toBe(0);
  });

  it("is not doubled when another device put the block back", async () => {
    const { app, readsWork } = await eraseUnread();
    readsWork();
    app.outside(day, before);
    await app.step(() => app.writing().close());

    expect(app.note(day)).toBe(before);
    expect(app.writing().toast).toBeNull();
    expect(appFiles.files.size).toBe(0);
  });

  it("is kept after a Retry of the deletion that could not read the note either", async () => {
    const { app } = await eraseUnread();
    await app.step(() => app.writing().setText(""));
    await app.step(() => app.writing().toast?.retry());
    expect(app.writing().toast?.waits).toBe(true);
    await app.step(() => app.writing().setText("milk"));
    const next = await restartApp(app);
    expect(next.writing().toast?.waits).toBe(true);
    await next.step(() => next.writing().toast?.retry());

    expect(next.note(day)).toBe(milkOnce);
  });
});

it("waits when one erased line is typed back after its save landed unseen and another app added a line", async () => {
  const pair = before.replace("- milk", "- milk\n- honey");
  const app = await erase(pair);
  await app.step(() => app.writing().setText("honey"));
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await waitFor(() => expect(writes.waiting()).toBe(1));
  const readsWork = app.failReads(99);
  app.outside(day, pair.replace("- milk", "- jam"));
  await writes.next("fails");
  await writes.release();
  await app.settle();
  await app.step(() => app.writing().setText("milk\nhoney"));
  readsWork();
  await app.step(() => app.writing().close());
  expect(app.writing().toast?.waits).toBe(true);
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toContain("- milk");
});

describe("text typed back over a deletion that failed, once another app deleted the block", () => {
  async function typeBack() {
    const app = await erase();
    app.failWrites(day);
    await app.step(() => app.writing().close());
    app.outside(day, gone);
    await app.step(() => app.writing().setText("milk"));
    return app;
  }

  it.each([
    ["a close", async (app: JournalApp) => {
      await app.step(() => app.writing().close());
      return app;
    }],
    ["a new start", (app: JournalApp) => restartApp(app)],
  ])("waits under a toast after %s", async (_how, meetsTheNote) => {
    const app = await meetsTheNote(await typeBack());
    expect(app.note(day)).toBe(gone);
    expect(app.writing().toast?.waits).toBe(true);
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(`${gone}\n9:00\n- milk\n`);
    expect(appFiles.files.size).toBe(0);
  });
});

it("keeps text typed back over an edit when the app never learned that the edit landed", async () => {
  const app = await startApp({ [dailyPath(day)]: before });
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText("oat milk"));
  app.dieAfterLanding();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await app.act(() => app.writing().setText("milk"));
  expect(appFiles.files.size).toBe(1);
  await writes.next("lands");
  await app.settle();
  const next = await restartApp(app);
  if (next.writing().toast != null) {
    await next.step(() => next.writing().toast?.retry());
  }

  expect(next.note(day)).toBe(before);
  expect(appFiles.files.size).toBe(0);
});

describe("an edit that landed unseen", () => {
  async function landUnseen(note: string, text: string, outside: string) {
    const app = await startApp({ [dailyPath(day)]: note });
    await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
    await app.step(() => app.writing().setText(text));
    app.failSilentlyAfterLanding();
    const writes = app.holdWrites();
    await app.act(() => app.writing().close());
    await waitFor(() => expect(writes.waiting()).toBe(1));
    const readsWork = app.failReads(99);
    await writes.next("lands");
    await writes.release();
    await app.settle();
    expect(app.note(day)).toBe(note.replace("milk", "oat milk"));
    app.outside(day, outside);
    return { app, readsWork };
  }

  async function typeThenRetry(app: JournalApp, readsWork: () => void, text: string) {
    await app.step(() => app.writing().setText(text));
    await app.step(() => app.writing().close());
    expect(app.writing().toast?.waits).toBe(true);
    readsWork();
    await app.step(() => app.writing().toast?.retry());
  }

  it("gives way to the old text typed back, once another app reworded it", async () => {
    const reworded = before.replace("milk", "oat milk, large");
    const { app, readsWork } = await landUnseen(before, "oat milk", reworded);
    await typeThenRetry(app, readsWork, "milk");

    expect(app.note(day)).toBe(`${reworded}\n9:00\n- milk\n`);
    expect(app.writing().toast).toBeNull();
  });

  it.each(["bread", "milk"])("puts back only the line that went, not the %s beside it", async (beside) => {
    const pair = before.replace("- milk", `- milk\n- ${beside}`);
    const reworded = pair.replace("milk", "oat milk, large");
    const { app, readsWork } = await landUnseen(pair, `oat milk\n${beside}`, reworded);
    await typeThenRetry(app, readsWork, `milk\n${beside}`);

    expect(app.note(day)).toBe(`${reworded}\n9:00\n- milk\n`);
    expect(app.writing().toast).toBeNull();
  });

  it("keeps other new text in the block that another app reworded", async () => {
    const reworded = before.replace("milk", "oat milk, large");
    const { app, readsWork } = await landUnseen(before, "oat milk", reworded);
    await typeThenRetry(app, readsWork, "tea");

    expect(app.note(day)).toBe(reworded.replace("- oat", "- tea\n- oat"));
    expect(app.writing().toast).toBeNull();
  });

  it("is not written twice by a Retry after another app moved it to another time", async () => {
    const moved = before.replace("9:00\n- milk", "9:30\n- oat milk") + theirs;
    const { app, readsWork } = await landUnseen(before, "oat milk", moved);
    readsWork();
    await app.step(() => app.writing().toast?.retry());

    expect(app.note(day)).toBe(moved);
    expect(app.writing().toast).toBeNull();
  });
});

it("shows no toast when another app made the same change and moved the block", async () => {
  const outside = before.replace("9:00", "9:30") + theirs;
  const app = await startApp({ [dailyPath(day)]: before.replace("- milk", "- milk\n- bread") });
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText("milk"));
  app.outside(day, outside);
  await app.step(() => app.writing().close());

  expect(app.note(day)).toBe(outside);
  expect(app.writing().toast).toBeNull();
});

it("names the one line of a block that Retry could not delete, and writes the rest no second time", async () => {
  const pair = before.replace("- milk", "- milk\n- bread");
  const outside = pair.replace("9:00", "9:30") + theirs;
  const app = await startApp({ [dailyPath(day)]: pair });
  await app.step(() => app.writing().edit(app.page().blocks, 1, 0));
  await app.step(() => app.writing().setText("bread"));
  app.outside(day, outside);
  await app.step(() => app.writing().close());
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toBe(outside);
  expect(message(app)).toBe(stillHolds);
});

it("puts back text typed over a deletion that the app read as done", async () => {
  const app = await erase();
  app.failSilentlyAfterLanding();
  await app.step(() => app.writing().save(""));
  expect(app.writing().toast).toBeNull();
  await app.step(() => app.writing().setText("milk"));
  await app.step(() => app.writing().close());
  expect(app.writing().toast?.waits).toBe(true);
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toBe(`${gone}\n9:00\n- milk\n`);
  expect(app.writing().toast).toBeNull();
});

it("asks about a failed deletion, without the words of an edit, once its neighbours changed", async () => {
  const app = await erase();
  app.failWrites(day);
  await app.step(() => app.writing().close());
  const outside = before.replace("early", "early walk").replace("noon", "noon nap");
  app.outside(day, outside);
  await saveAnotherLine(app);
  expect(app.note(day)).toBe(outside + tea);
  expect(message(app)).toBe(changed);
  await app.step(() => app.writing().toast?.retry());

  expect(app.note(day)).toBe(outside.replace("9:00\n- milk\n\n", "") + tea);
  expect(app.writing().toast).toBeNull();
});

it("asks before it deletes a block that changed and then came back", async () => {
  const app = await erase();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await waitFor(() => expect(writes.waiting()).toBe(1));
  app.outside(day, before.replace("milk", "soy milk"));
  await writes.next("fails");
  await writes.release();
  await app.settle();
  app.outside(day, before);
  await saveAnotherLine(app);

  expect(app.note(day)).toBe(before + tea);
  expect(message(app)).toBe(changed);
});

it("still asks after a Retry that could not read the note, once the changed block came back", async () => {
  const app = await erase();
  const first = app.holdWrites();
  await app.act(() => app.writing().close());
  await waitFor(() => expect(first.waiting()).toBe(1));
  app.outside(day, before.replace("milk", "soy milk"));
  await first.next("fails");
  await first.release();
  await app.settle();
  app.outside(day, before);
  await app.refresh();
  const readsWork = app.failReads(99);
  await app.step(() => app.writing().toast?.retry());
  readsWork();
  expect(app.note(day)).toBe(before);
  await saveAnotherLine(app);

  expect(app.note(day)).toBe(before + tea);
  expect(message(app)).toBe(changed);
});

it("keeps text typed back while the deletion runs when the app dies as it lands", async () => {
  const app = await erase();
  app.dieAfterLanding();
  const writes = app.holdWrites();
  await app.act(() => app.writing().close());
  await app.act(() => app.writing().setText("milk"));
  expect(appFiles.files.size).toBe(1);
  await writes.next("lands");
  await app.settle();
  const next = await restartApp(app);
  expect(next.note(day)).toBe(gone);
  await next.step(() => next.writing().toast?.retry());

  expect(next.note(day)).toBe(`${gone}\n9:00\n- milk\n`);
});
