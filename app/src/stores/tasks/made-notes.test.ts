import { beforeEach, describe, expect, it, vi } from "vitest";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import {
  MADE_NOTES_KEPT,
  dropMadeNote,
  followMadeNote,
  keepMadeNote,
  madeAfter,
  madeNote,
} from "./made-notes";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

const text = (title: string) => `---\ntitle: ${title}\n---\n`;
const made = { previous: "vault/Call.md", uri: "vault/Call 2.md", text: text("Call") };

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("the record of a note that a tick made", () => {
  it("is found by the note and by the task before it", () => {
    keepMadeNote(made);

    expect(madeNote(made.uri)).toEqual(made);
    expect(madeAfter(made.previous)).toEqual([made]);
    expect(madeNote(made.previous)).toBeNull();
    expect(madeAfter(made.uri)).toEqual([]);
  });

  it("is found when Android spells the uri another way", () => {
    const uri = "content://docs/tree/primary%3AVault/document/primary%3AVault%2FTasks%2FCall.md";
    keepMadeNote({ ...made, uri });

    expect(madeNote(uri.replaceAll("%2F", "/"))?.uri).toBe(uri);
  });

  it("holds the newest text for a note made again", () => {
    keepMadeNote(made, 1);
    keepMadeNote({ ...made, text: text("Call Dad") }, 2);

    expect(madeAfter(made.previous)).toEqual([{ ...made, text: text("Call Dad") }]);
  });

  it("goes with its note", () => {
    keepMadeNote(made);
    dropMadeNote(made.uri);

    expect(sharedFakeAppFiles.files.size).toBe(0);
  });

  it("follows the app's own write, and not one after an edit", () => {
    keepMadeNote(made);
    followMadeNote(made.uri, made.text, text("Ticked"));
    expect(madeNote(made.uri)?.text).toBe(text("Ticked"));

    followMadeNote(made.uri, text("Edited"), text("Edited and ticked"));
    expect(madeNote(made.uri)?.text).toBe(text("Ticked"));
  });

  it("keeps a set number, newest first", () => {
    for (let at = 0; at < MADE_NOTES_KEPT + 5; at += 1) {
      keepMadeNote({ ...made, uri: `vault/${at}.md` }, 1_000 + at);
    }

    expect(sharedFakeAppFiles.files.size).toBe(MADE_NOTES_KEPT);
    expect(madeNote("vault/4.md")).toBeNull();
    expect(madeNote("vault/5.md")).not.toBeNull();
  });

  it("reads as none when its file is damaged", () => {
    keepMadeNote(made);
    for (const name of sharedFakeAppFiles.files.keys()) {
      sharedFakeAppFiles.files.set(name, '{"previous":');
    }

    expect(madeNote(made.uri)).toBeNull();
  });

  it("costs nothing but the record when the disk is full", () => {
    sharedFakeAppFiles.failWrites();
    keepMadeNote(made);

    expect(madeNote(made.uri)).toBeNull();
  });
});
