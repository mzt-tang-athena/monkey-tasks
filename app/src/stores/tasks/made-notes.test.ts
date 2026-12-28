import { beforeEach, describe, expect, it, vi } from "vitest";
import { sharedFakeAppFiles } from "@/testing/fake-app-files";
import type { TaskItem } from "@/types/task";
import {
  MADE_NOTES_KEPT,
  followMadeNote,
  forgetNote,
  keepMadeNote,
  madeAfter,
  recordOf,
} from "./made-notes";
import { contentHash } from "./spawn";
import { taskFromText } from "./task-notes";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

const noteAt = (uri: string, created = "2026-11-02T09:00:01", title = "Call"): TaskItem => {
  const text = `---\nkind: "[[tasks]]"\ncreated: ${created}\ntitle: ${title}\n---\n\nA private line.\n`;
  const note = taskFromText({ id: uri, uri, fileName: "Call.md", name: "Call" }, text);
  if (note == null) {
    throw new Error("the note did not read");
  }
  return note;
};
const task = noteAt("vault/Call.md", "2026-10-20T09:00:00");
const next = noteAt("vault/Call 2.md");
const hash = contentHash(next.text);

beforeEach(() => {
  sharedFakeAppFiles.reset();
});

describe("the record of a note that a tick made", () => {
  it("is found by the note and by the task before it", () => {
    keepMadeNote(task, next, hash);

    expect(recordOf(next)?.hash).toBe(hash);
    expect(madeAfter(task)).toEqual([next.uri]);
    expect(recordOf(task)).toBeNull();
    expect(madeAfter(next)).toEqual([]);
  });

  it("holds no text of the note", () => {
    keepMadeNote(task, next, hash);

    expect([...sharedFakeAppFiles.files.values()].join()).not.toContain("private");
  });

  it("says nothing about another note that takes the name of either", () => {
    keepMadeNote(task, next, hash);

    expect(recordOf(noteAt(next.uri, "2026-12-01T09:00:00"))).toBeNull();
    expect(madeAfter(noteAt(task.uri, "2026-12-01T09:00:00"))).toEqual([]);
  });

  it("is found when Android spells the uri another way", () => {
    const uri = "content://docs/tree/primary%3AVault/document/primary%3AVault%2FTasks%2FCall.md";
    keepMadeNote(task, noteAt(uri), hash);

    expect(recordOf(noteAt(uri.replaceAll("%2F", "/")))?.next.uri).toBe(uri);
  });

  it("holds the newest state of a note kept twice", () => {
    keepMadeNote(task, next, hash, 1);
    keepMadeNote(task, next, null, 2);

    expect(madeAfter(task)).toEqual([next.uri]);
    expect(recordOf(next)?.hash).toBeNull();
  });

  it.each([task, next])("goes with either of its notes", ({ uri }) => {
    keepMadeNote(task, next, hash);
    forgetNote(uri);

    expect(sharedFakeAppFiles.files.size).toBe(0);
  });

  it("follows the app's own write, and not one after an edit", () => {
    const ticked = noteAt(next.uri, undefined, "Ticked").text;
    keepMadeNote(task, next, hash);
    followMadeNote(next.uri, next.text, ticked);
    expect(recordOf(next)?.hash).toBe(contentHash(ticked));

    followMadeNote(next.uri, noteAt(next.uri, undefined, "Edited").text, next.text);
    expect(recordOf(next)?.hash).toBe(contentHash(ticked));
  });

  it("keeps a set number, newest first", () => {
    const made = (at: number) => noteAt(`vault/${at}.md`);
    for (let at = 0; at < MADE_NOTES_KEPT + 5; at += 1) {
      keepMadeNote(task, made(at), hash, 1_000 + at);
    }

    expect(sharedFakeAppFiles.files.size).toBe(MADE_NOTES_KEPT);
    expect(recordOf(made(4))).toBeNull();
    expect(recordOf(made(5))).not.toBeNull();
  });

  it.each(['{"previous":', "{}", '{"previous":{"uri":"vault/Call.md"},"next":{}}'])(
    "reads as none when its file holds %s",
    (damaged) => {
      keepMadeNote(task, next, hash);
      for (const name of sharedFakeAppFiles.files.keys()) {
        sharedFakeAppFiles.files.set(name, damaged);
      }

      expect(recordOf(next)).toBeNull();
      expect(madeAfter(task)).toEqual([]);
    },
  );

  it("costs nothing but the record when the disk is full", () => {
    sharedFakeAppFiles.failWrites();
    keepMadeNote(task, next, hash);

    expect(recordOf(next)).toBeNull();
  });
});
