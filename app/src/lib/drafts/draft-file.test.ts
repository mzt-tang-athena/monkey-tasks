import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import { readBreadcrumbs, resetBreadcrumbs } from "@/lib/breadcrumbs";
import { DRAFTS_BEFORE_FAILURES } from "@/testing/drafts-before-failures";
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";
import { dropDraft, keepDraft, keptDrafts, type Draft } from "./draft-file";
import {
  endReturn,
  markSending,
  returnedDraft,
  routesOf,
  startReturn,
  waitingDrafts,
} from "./returning";

const capture: Draft<"capture-planner"> = {
  kind: "capture-planner",
  id: 1,
  place: "open",
  fields: {
    text: "Buy milk",
    references: ["oatmeal"],
    target: { kind: "list", name: "Focus" },
    day: "2026-12-30",
  },
};
const note: Draft<"new-note"> = {
  kind: "new-note",
  id: 2,
  place: "open",
  fields: { title: "Trip", body: "Pack socks" },
};

const inboxNote: Draft<"inbox-note"> = {
  kind: "inbox-note",
  id: 3,
  place: "open",
  fields: {
    folder: "content://vault",
    uri: "content://vault/Inbox%2F50% off.md",
    fileName: "50% off.md",
    base: "half price",
    text: "half price today",
  },
};

function putFile(kind: string, value: unknown): string {
  const name = `monkey-tasks-draft-${kind}-7.json`;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  new appFiles.File(appFiles.document, name).writeSync(text);
  return name;
}

beforeEach(() => {
  appFiles.reset();
  resetBreadcrumbs();
  endReturn();
});

describe("a kept draft", () => {
  it("comes back whole, the newest first", () => {
    keepDraft(capture);
    keepDraft(note);

    expect(keptDrafts()).toEqual([note, capture]);
  });

  it("does not come back once it is dropped", () => {
    keepDraft(capture);
    dropDraft(capture);

    expect(keptDrafts()).toEqual([]);
  });

  it("holds the last text written", () => {
    for (const text of ["B", "Bu", "Buy"]) {
      keepDraft({ ...capture, fields: { ...capture.fields, text } });
    }

    expect(keptDrafts().map(({ fields }) => fields)).toEqual([{ ...capture.fields, text: "Buy" }]);
  });

  it.each([
    ["while the text lands", () => appFiles.tearNextWrite(), "Pack socks"],
    ["before the move", () => appFiles.killBeforeMove(), "Pack socks"],
    ["during the move", () => appFiles.killDuringMove(), "Pack socks!"],
  ])("loses the last key at most when a kill lands %s", (_when, kill, body) => {
    keepDraft(note);
    kill();
    keepDraft({ ...note, fields: { ...note.fields, body: "Pack socks!" } });

    expect(keptDrafts()).toEqual([{ ...note, fields: { ...note.fields, body } }]);
  });
});

describe("a draft file from before a draft held its failure", () => {
  it("keeps every field, says nothing of a save, and reads as hidden", () => {
    for (const [name, text] of Object.entries(DRAFTS_BEFORE_FAILURES)) {
      new appFiles.File(appFiles.document, name).writeSync(text);
    }

    expect(keptDrafts().reverse()).toMatchObject(
      Object.values(DRAFTS_BEFORE_FAILURES).map((text) => {
        const { kind, id, fields } = JSON.parse(text);
        return { kind, id, place: "hidden", fields };
      }),
    );
    expect(keptDrafts().every((draft) => draft.failure === undefined)).toBe(true);
  });
});

describe("the place in a draft file", () => {
  it.each([
    ["open", { place: "open" }, "open"],
    ["hidden", { place: "hidden" }, "hidden"],
    ["closed", { place: "closed" }, "closed"],
    ["open from an older version", { open: true }, "open"],
    ["hidden when an older version closed it", { open: false }, "hidden"],
    ["hidden for a word this version does not know", { place: "gone" }, "hidden"],
    ["hidden with no place", {}, "hidden"],
  ])("reads %s", (_what, value, place) => {
    putFile("new-note", { ...note, place: undefined, ...value });

    expect(keptDrafts()).toEqual([{ ...note, place }]);
  });
});

describe("a draft file with bad values", () => {
  it.each([
    ["text for a failure", "disk full"],
    ["a failure with no time", { message: "disk full" }],
    ["a failure with a time in words", { at: "now", message: "disk full" }],
    ["a failure with no message", { at: 5 }],
    ["no failure", null],
  ])("keeps the draft and reads no failure from %s", (_what, failure) => {
    putFile("new-note", { ...note, failure });

    expect(keptDrafts()).toEqual([note]);
  });

  it.each([
    [
      "the whole ones of a list",
      [null, 3, { uri: "a.md" }, { uri: "b.md", text: 5 }, { uri: "c.md", text: "C" }],
      [{ uri: "c.md", text: "C" }],
    ],
    ["none of a word", "c.md", []],
    ["none when it has none", undefined, []],
  ])("keeps the typed name and, of the notes beside it, %s", (_what, beside, kept) => {
    const fields = { ...inboxNote.fields, beside };
    putFile("task-name", { kind: "task-name", id: 7, place: "open", fields });

    expect(keptDrafts().map(({ fields }) => fields)).toEqual([{ ...inboxNote.fields, beside: kept }]);
  });

  it("keeps a draft with fields this version does not know", () => {
    const failure = { at: 5, message: "disk full" };
    putFile("new-note", { ...note, color: "red", failure: { ...failure, code: 28 } });

    expect(keptDrafts()).toEqual([{ ...note, failure }]);
  });

  it("keeps the text of a capture and leaves out the rest", () => {
    putFile("capture-lists", {
      kind: "capture-lists",
      id: 7,
      place: 5,
      fields: { text: "Buy milk", references: [3, "oatmeal"], target: { kind: "list" }, day: "2026-02-31" },
    });

    expect(keptDrafts()).toEqual([
      {
        kind: "capture-lists",
        id: 7,
        place: "hidden",
        fields: { text: "Buy milk", references: ["oatmeal"], target: null, day: null },
      },
    ]);
  });

  it.each([
    ["text that is not JSON", "{"],
    ["no text field", { kind: "new-note", id: 7, place: "open", fields: {} }],
    ["an unknown kind", { kind: "toString", id: 7, place: "open", fields: { text: "a" } }],
    ["nothing", null],
  ])("stays on disk and opens nothing with %s", (_what, value) => {
    const name = putFile("new-note", value);

    expect(startReturn()).toBeNull();
    expect([...appFiles.files.keys()].some((path) => path.endsWith(name))).toBe(true);
    expect(readBreadcrumbs().at(-1)?.detail).toBe(`draft unreadable ${name}`);
  });
});

describe("a start", () => {
  it("returns the newest draft whose sheet was open", () => {
    keepDraft(capture);
    keepDraft({ ...note, place: "closed" });

    expect(startReturn()).toEqual(capture);
    expect(returnedDraft("new-note")).toBeNull();
    expect(returnedDraft("capture-planner")).toEqual(capture);
  });

  it("opens normally after a return that never settled, with the draft kept", () => {
    keepDraft(note);
    startReturn();

    expect(startReturn()).toBeNull();
    expect(keptDrafts()).toEqual([{ ...note, place: "hidden" }]);
  });

  it("hides every other open draft, and leaves what the user closed", () => {
    keepDraft(capture);
    keepDraft({ ...note, place: "closed" });
    keepDraft(inboxNote);

    expect(startReturn()).toEqual(inboxNote);
    expect(keptDrafts().map(({ place }) => place)).toEqual(["hidden", "closed", "hidden"]);
    expect(waitingDrafts().map(({ place }) => place)).toEqual(["open", "closed", "hidden"]);
  });

  it("opens normally when it cannot mark the draft first", () => {
    keepDraft(note);
    appFiles.failWrites();

    expect(startReturn()).toBeNull();
  });

  it("leaves out a draft whose save is still running", () => {
    keepDraft(note);
    const landed = markSending(note);

    expect(startReturn()).toBeNull();
    landed();
    expect(startReturn()).toEqual(note);
  });
});

describe("the screen a draft returns to", () => {
  it.each([
    ["the Planner on its day", capture, ["/planner?day=2026-12-30"]],
    [
      "the Planner with no day",
      { ...capture, fields: { ...capture.fields, day: null } },
      ["/planner"],
    ],
    ["the Inbox", note, ["/inbox"]],
    [
      "the note over the Inbox",
      inboxNote,
      ["/inbox", "/note/content%3A%2F%2Fvault%2FInbox%252F50%25%20off.md"],
    ],
    ["Lists, where a start opens", { ...capture, kind: "capture-lists" as const }, []],
  ])("is %s", (_where, draft, routes) => {
    expect(routesOf(draft)).toEqual(routes);
  });
});
