import { beforeEach, describe, expect, it, vi } from "vitest";
import { NoteChangedError } from "@/lib/vault/notes";

// The editor writes through two doors: the note helpers and the SAF
// document calls a rename needs. Both are recorded here so a test can
// see the order the file system saw.

const state = vi.hoisted(() => ({
  writes: [] as { uri: string; text: string }[],
  deletes: [] as string[],
  creates: [] as { folder: string; fileName: string; mime: string }[],
  events: [] as string[],
  createdUri: "",
  failWrite: false,
  fileText: "",
}));

vi.mock("expo-file-system/legacy", () => ({
  StorageAccessFramework: {
    createFileAsync: async (
      folder: string,
      fileName: string,
      mime: string,
    ) => {
      state.creates.push({ folder, fileName, mime });
      state.events.push("create");
      return state.createdUri;
    },
  },
  deleteAsync: async (uri: string) => {
    state.deletes.push(uri);
    state.events.push("delete");
  },
  EncodingType: { UTF8: "utf8" },
}));

vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  class DocumentFile {
    constructor(private readonly uri: string) {}
    text = async () => state.fileText;
    open() {
      const uri = this.uri;
      return {
        writeBytes: async (bytes: Uint8Array) => {
          if (state.failWrite) {
            throw new Error("disk full");
          }
          state.writes.push({ uri, text: new TextDecoder().decode(bytes) });
          state.events.push("write");
        },
        close: () => undefined,
      };
    }
  }
  function File(...parts: (string | { uri: string })[]) {
    const [first] = parts;
    return typeof first === "string" && first.startsWith("content://")
      ? new DocumentFile(first)
      : new sharedFakeAppFiles.File(...parts);
  }
  File.prototype = sharedFakeAppFiles.File.prototype;
  return {
    FileMode: { Truncate: "wt" },
    Paths: { document: sharedFakeAppFiles.document },
    Directory: sharedFakeAppFiles.Directory,
    File,
  };
});

import {
  validateNote,
  workFrontmatter,
  type DeedFrontmatter,
} from "@mzt-tang-athena/schemas";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import { safAdapter } from "@/lib/vault/adapters/saf";
import { saveTaskEdit } from "./save-task-edit";
import type { TaskEdit, TaskItem } from "@/types/task";

const OLD_URI =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks%2FCall.md";
const FOLDER_URI =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks";
const NEW_URI =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks%2FNew%20name.md";

function task(): TaskItem {
  return {
    id: OLD_URI,
    uri: OLD_URI,
    fileName: "Call.md",
    name: "Call",
    text: '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2026-10-21\nreminders:\n  - 2026-10-21T09:00\nlist: "[[Focus]]"\n---\n\nOld body.\n',
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "quiet",
      due: "2026-10-21",
      reminders: ["2026-10-21T09:00"],
      list: "[[Focus]]",
    },
    body: "\nOld body.\n",
  };
}

function edit(overrides: Partial<TaskEdit> = {}): TaskEdit {
  return {
    name: "Call",
    due: "2026-10-21",
    recurrence: null,
    list: "Focus",
    reminders: ["2026-10-21T09:00"],
    alertWeight: "quiet",
    body: "\nOld body.\n",
    ...overrides,
  };
}

beforeEach(() => {
  state.writes.length = 0;
  state.deletes.length = 0;
  state.creates.length = 0;
  state.events.length = 0;
  state.createdUri = NEW_URI;
  state.failWrite = false;
  state.fileText = task().text;
});

describe("saveTaskEdit", () => {
  it("writes a changed due date and refreshes the row", async () => {
    const item = task();
    const result = await saveTaskEdit(safAdapter, item, edit({ due: "2026-10-25" }));

    expect(state.writes).toHaveLength(1);
    expect(state.creates).toHaveLength(0);
    expect(state.deletes).toHaveLength(0);
    expect(state.writes[0].uri).toBe(OLD_URI);
    expect(state.writes[0].text).toContain("due: 2026-10-25");
    expect(state.writes[0].text).not.toContain("due: 2026-10-21");
    expect(result.uri).toBe(OLD_URI);
    expect(result.text).toBe(state.writes[0].text);
    expect(result.data?.due).toBe("2026-10-25");
    expect(result.body).toBe("\nOld body.\n");
  });

  it("turns a task into a quest that vault-check reads", async () => {
    const result = await saveTaskEdit(
      safAdapter,
      task(),
      edit({ kind: "[[quests]]" }),
    );

    const text = state.writes[0].text;
    const checked = validateNote("Call.md", text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[quests]]");
    expect(checked.note.values.status).toBeUndefined();
    expect(result.data?.kind).toBe("[[quests]]");
  });

  it("keeps the task kind when a quest has no date", async () => {
    await saveTaskEdit(
      safAdapter,
      task(),
      edit({ kind: "[[quests]]", due: null }),
    );

    const checked = validateNote("Call.md", state.writes[0].text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[tasks]]");
  });

  it("turns a repeating dated task into an evergreen that vault-check reads", async () => {
    const repeating: TaskItem = {
      ...task(),
      text: task().text.replace("due: 2026-10-21", "due: 2026-10-21\nrecurrence: FREQ=WEEKLY"),
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        due: "2026-10-21",
        recurrence: "FREQ=WEEKLY",
        reminders: ["2026-10-21T09:00"],
        list: "[[Focus]]",
      },
    };
    state.fileText = repeating.text;
    const result = await saveTaskEdit(
      safAdapter,
      repeating,
      edit({
        kind: "[[series]]",
        due: null,
        recurrence: null,
        reminders: [],
        list: null,
      }),
    );

    const text = state.writes[0].text;
    const checked = validateNote("Call.md", text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[series]]");
    expect(checked.note.values.makes).toBe("[[tasks]]");
    expect(text).not.toContain("due:");
    expect(text).not.toContain("recurrence:");
    expect(text).not.toContain("reminders:");
    expect(text).not.toContain("list:");
    expect(result.data?.kind).toBe("[[series]]");
  });

  it("drops a date and a rule from an evergreen even when the draft holds them", async () => {
    await saveTaskEdit(
      safAdapter,
      task(),
      edit({ kind: "[[series]]", due: "2026-10-25", recurrence: "FREQ=DAILY" }),
    );

    const text = state.writes[0].text;
    expect(text).not.toContain("due:");
    expect(text).not.toContain("recurrence:");
  });

  it("turns an evergreen back into a task and drops makes", async () => {
    const evergreenText =
      '---\nkind: "[[series]]"\ncreated: 2026-10-20\nmakes: "[[tasks]]"\n---\n\nOld body.\n';
    const item: TaskItem = {
      ...task(),
      text: evergreenText,
      data: { kind: "[[series]]", created: "2026-10-20", makes: "[[tasks]]" },
    };
    state.fileText = evergreenText;

    await saveTaskEdit(
      safAdapter,
      item,
      edit({ kind: "[[tasks]]", due: null, list: null, reminders: [] }),
    );

    const text = state.writes[0].text;
    const checked = validateNote("Call.md", text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[tasks]]");
    expect(text).not.toContain("makes:");
  });

  it("turns a task into a deed with the backlog status", async () => {
    const result = await saveTaskEdit(
      safAdapter,
      task(),
      edit({ kind: "[[deeds]]" }),
    );

    const checked = validateNote("Call.md", state.writes[0].text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[deeds]]");
    expect(checked.note.values.status).toBe("[[backlog]]");
    expect(result.data?.status).toBe("[[backlog]]");
  });

  it("turns a deed back into a task and drops its status", async () => {
    const deedText = task()
      .text.replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
      .replace("due: 2026-10-21", 'status: "[[active]]"\ndue: 2026-10-21');
    const item: TaskItem = {
      ...task(),
      text: deedText,
      data: {
        kind: "[[deeds]]",
        status: "[[active]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        due: "2026-10-21",
      },
    };
    state.fileText = deedText;

    await saveTaskEdit(safAdapter, item, edit({ kind: "[[tasks]]" }));

    const checked = validateNote("Call.md", state.writes[0].text, workFrontmatter);
    expect(checked.errors).toBeNull();
    expect(checked.note.values.kind).toBe("[[tasks]]");
    expect(checked.note.values.status).toBeUndefined();
  });

  it("writes the month-end rule for a due day after the 28th (ticket 0066)", async () => {
    const result = await saveTaskEdit(
      safAdapter,
      task(),
      edit({ due: "2027-01-31", recurrence: "FREQ=MONTHLY" }),
    );
    expect(result.data?.recurrence).toBe("FREQ=MONTHLY;BYMONTHDAY=-1");
    expect(state.writes[0].text).toContain(
      "recurrence: FREQ=MONTHLY;BYMONTHDAY=-1",
    );
  });

  it("writes the rule again when the due day changes (ticket 0066)", async () => {
    const item: TaskItem = {
      ...task(),
      text: task().text.replace(
        "due: 2026-10-21",
        "due: 2027-01-31\nrecurrence: FREQ=MONTHLY;BYMONTHDAY=-1",
      ),
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        due: "2027-01-31",
        recurrence: "FREQ=MONTHLY;BYMONTHDAY=-1",
        reminders: ["2026-10-21T09:00"],
        list: "[[Focus]]",
      },
    };
    state.fileText = item.text;
    const moved = await saveTaskEdit(
      safAdapter,
      item,
      edit({ due: "2027-02-15", recurrence: "FREQ=MONTHLY;BYMONTHDAY=-1" }),
    );
    expect(moved.data?.recurrence).toBe("FREQ=MONTHLY");
    // A new time on the same day keeps the rule.
    const retimed = await saveTaskEdit(
      safAdapter,
      item,
      edit({
        due: "2027-01-31T09:00",
        recurrence: "FREQ=MONTHLY;BYMONTHDAY=-1",
      }),
    );
    expect(retimed.data?.recurrence).toBe("FREQ=MONTHLY;BYMONTHDAY=-1");
  });

  it("writes the weight harsh once, in place", async () => {
    const weighted =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2026-10-21\nalert weight: quiet\nreminders:\n  - 2026-10-21T09:00\nlist: "[[Focus]]"\n---\n\nOld body.\n';
    const item: TaskItem = { ...task(), text: weighted };
    state.fileText = weighted;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ alertWeight: "harsh" }),
    );

    expect(result.text).toBe(weighted.replace("alert weight: quiet", "alert weight: harsh"));
    expect(result.text.match(/alert weight/g)).toHaveLength(1);
    expect(result.data?.["alert weight"]).toBe("harsh");
  });

  it("adds the weight for an alarm only when the note has none", async () => {
    const item = task();
    state.fileText = item.text;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ alertWeight: "harsh" }),
    );

    expect(result.text.match(/^alert weight: harsh$/gm)).toHaveLength(1);
    expect(result.data?.["alert weight"]).toBe("harsh");
  });

  it("removes the weight for a normal reminder and leaves no blank line", async () => {
    const harsh =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ndue: 2026-10-21\nalert weight: harsh\nreminders:\n  - 2026-10-21T09:00\nlist: "[[Focus]]"\n---\n\nOld body.\n';
    const item: TaskItem = {
      ...task(),
      text: harsh,
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "harsh",
        due: "2026-10-21",
        reminders: ["2026-10-21T09:00"],
        list: "[[Focus]]",
      },
    };
    state.fileText = harsh;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ alertWeight: "quiet" }),
    );

    expect(result.text).toBe(harsh.replace("alert weight: harsh\n", ""));
    expect(result.text).not.toContain("alert weight");
    expect(result.data?.["alert weight"]).toBe("quiet");
  });

  it("leaves the note untouched when the weight does not change", async () => {
    const item = task();
    state.fileText = item.text;

    const result = await saveTaskEdit(safAdapter, item, edit());

    expect(state.writes).toHaveLength(0);
    expect(result.text).toBe(item.text);
  });

  it("clears a property when the edit has no value for it", async () => {
    const result = await saveTaskEdit(
      safAdapter,
      task(),
      edit({ due: null, reminders: [], list: null }),
    );

    expect(result.text).not.toContain("due:");
    expect(result.text).not.toContain("reminders");
    expect(result.text).not.toMatch(/^lists?:/m);
    expect(result.data?.due).toBeUndefined();
    expect(result.data?.reminders).toBeUndefined();
    expect(result.data?.list).toBeUndefined();
  });

  it("writes the list as one scalar", async () => {
    const minimal: TaskItem = {
      ...task(),
      text: '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n\nOld body.\n',
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
      },
    };
    state.fileText = minimal.text;

    const result = await saveTaskEdit(
      safAdapter,
      minimal,
      edit({
        list: "Errands",
        reminders: ["2026-10-25T08:00"],
      }),
    );

    expect(result.text).toContain('list: "[[Errands]]"');
    expect(result.text).not.toContain("lists");
    expect(result.text).toContain("reminders:\n  - 2026-10-25T08:00");
    expect(result.data?.list).toBe("[[Errands]]");
    expect(result.data?.reminders).toEqual(["2026-10-25T08:00"]);
    expect(result.warnings).toBeUndefined();
  });

  it("keeps the warning after a save that leaves the bad value", async () => {
    const loud =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nalert weight: loud\n---\n\nOld body.\n';
    const item: TaskItem = {
      ...task(),
      text: loud,
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
      },
    };
    state.fileText = loud;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ reminders: [] }),
    );

    expect(result.text).toContain("alert weight: loud");
    expect(result.warnings).toEqual([
      'alert weight "loud" is not harsh or quiet, so it is a normal reminder',
    ]);
  });

  it("drops a legacy two-link lists field on a save", async () => {
    const legacy =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nlists:\n  - "[[Focus]]"\n  - "[[Home]]"\n---\n\nOld body.\n';
    const item: TaskItem = {
      ...task(),
      text: legacy,
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        list: "[[Focus]]",
      },
    };
    state.fileText = legacy;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ list: "Home", reminders: [] }),
    );

    expect(result.text).toContain('list: "[[Home]]"');
    expect(result.text).not.toContain("lists:");
    expect(result.text.match(/\[\[(Focus|Home)\]\]/g)).toHaveLength(1);
    expect(result.data?.list).toBe("[[Home]]");
    expect(result.data).not.toHaveProperty("lists");
  });

  it("clears both list keys when a legacy note's list is cleared", async () => {
    const legacy =
      '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\nlists:\n  - "[[Focus]]"\n  - "[[Home]]"\n---\n\nOld body.\n';
    const item: TaskItem = {
      ...task(),
      text: legacy,
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        list: "[[Focus]]",
      },
    };
    state.fileText = legacy;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ list: null, reminders: [] }),
    );

    expect(result.text).not.toMatch(/^lists?:/m);
    expect(result.data?.list).toBeUndefined();
  });

  it("replaces the body below the frontmatter", async () => {
    const result = await saveTaskEdit(
      safAdapter,
      task(),
      edit({ body: "\nNew body.\n" }),
    );

    expect(result.text).not.toContain("Old body");
    expect(result.text.endsWith('---\n\nNew body.\n')).toBe(true);
    expect(result.body).toBe("\nNew body.\n");
  });

  it("creates the new file, then deletes the old one on a rename", async () => {
    const result = await saveTaskEdit(safAdapter, task(), edit({ name: "New name" }));

    expect(state.creates).toEqual([
      { folder: FOLDER_URI, fileName: "New name.md", mime: "text/markdown" },
    ]);
    expect(state.writes).toEqual([{ uri: NEW_URI, text: result.text }]);
    expect(state.deletes).toEqual([OLD_URI]);
    // SAF has no rename: create, write, then delete the old file.
    expect(state.events).toEqual(["create", "write", "delete"]);
    expect(result.uri).toBe(NEW_URI);
    expect(result.fileName).toBe("New name.md");
    expect(result.name).toBe("New name");
    // The row keeps its identity so the list does not remount it.
    expect(result.id).toBe(OLD_URI);
  });

  it("renames a Dock note in Dock", async () => {
    const dockOld = OLD_URI.replace("%2FTasks%2F", "%2FDock%2F");
    const dockFolder = FOLDER_URI.replace("%2FTasks", "%2FDock");
    state.createdUri = NEW_URI.replace("%2FTasks%2F", "%2FDock%2F");
    const item: TaskItem = { ...task(), id: dockOld, uri: dockOld };

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ name: "New name" }),
    );

    // A rename is a create in the note's own folder, so a Dock note
    // stays in Dock.
    expect(state.creates).toEqual([
      { folder: dockFolder, fileName: "New name.md", mime: "text/markdown" },
    ]);
    expect(state.deletes).toEqual([dockOld]);
    expect(result.uri).toBe(state.createdUri);
  });

  it("writes the typed title when the provider renames on a rename", async () => {
    state.createdUri = NEW_URI.replace("New%20name.md", "New%20name%20(1).md");

    const result = await saveTaskEdit(safAdapter, task(), edit({ name: "New name" }));

    expect(result.fileName).toBe("New name (1).md");
    expect(result.text).toContain("title: New name");
    expect(result.data?.title).toBe("New name");
    expect(result.name).toBe("New name");
    // The create wrote the text for the name it asked for. The title
    // the new name needs follows it, into the same file.
    expect(state.writes.map((write) => write.uri)).toEqual([
      state.createdUri,
      state.createdUri,
    ]);
    expect(state.writes.at(-1)?.text).toBe(result.text);
    expect(state.events).toEqual(["create", "write", "write", "delete"]);
  });

  it("writes the typed title when the rename cleans the name", async () => {
    state.createdUri = NEW_URI.replace("New%20name.md", "Pay%20bill%20water.md");

    const result = await saveTaskEdit(safAdapter, task(), edit({ name: "Pay bill: water" }));

    expect(state.creates[0]?.fileName).toBe("Pay bill water.md");
    expect(result.fileName).toBe("Pay bill water.md");
    expect(result.data?.title).toBe("Pay bill: water");
    expect(state.writes).toEqual([{ uri: state.createdUri, text: result.text }]);
  });

  it("writes the typed title when the cleaned name keeps the file", async () => {
    const item: TaskItem = {
      ...task(),
      fileName: "Pay bill water.md",
      name: "Pay bill water",
    };

    const result = await saveTaskEdit(safAdapter, item, edit({ name: "Pay bill: water" }));

    // The file name already fits, so there is no rename.
    expect(state.creates).toEqual([]);
    expect(state.deletes).toEqual([]);
    expect(result.fileName).toBe("Pay bill water.md");
    expect(result.data?.title).toBe("Pay bill: water");
    expect(state.writes).toEqual([{ uri: OLD_URI, text: result.text }]);
  });

  it("writes no title when the file name holds the typed name", async () => {
    const result = await saveTaskEdit(safAdapter, task(), edit({ body: "\nNew body.\n" }));

    expect(result.text).not.toContain("title:");
    expect(result.data?.title).toBeUndefined();
  });

  it("refuses when the editor opened an older note than the store holds", async () => {
    const item = task();
    const opened = { ...item, body: "\nOpened body.\n" };
    // The store refreshed after the editor mounted: its text is newer
    // than the draft the user is looking at.
    state.fileText = item.text;

    await expect(
      saveTaskEdit(safAdapter, item, edit({ body: "\nNew body.\n" }), opened),
    ).rejects.toBeInstanceOf(NoteChangedError);

    expect(state.writes).toHaveLength(0);
  });

  it("refuses to save when the note changed on disk", async () => {
    const item = task();
    state.fileText = item.text.replace("Old body.", "Edited in Obsidian.");

    await expect(
      saveTaskEdit(safAdapter, item, edit({ body: "\nNew body.\n" })),
    ).rejects.toBeInstanceOf(NoteChangedError);

    expect(state.writes).toHaveLength(0);
    expect(state.deletes).toEqual([]);
    expect(state.creates).toEqual([]);
  });

  it("edits the title instead of renaming a titled note", async () => {
    const item: TaskItem = {
      ...task(),
      fileName: "Water plants 2026-10-27.md",
      name: "Water plants",
      text: '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\ntitle: Water plants\ndue: 2026-10-27\n---\n\nOld body.\n',
      data: {
        kind: "[[tasks]]",
        created: "2026-10-20",
        "alert weight": "quiet",
        title: "Water plants",
        due: "2026-10-27",
      },
    };
    state.fileText = item.text;

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ name: "Water the ferns", body: "\nNew body.\n" }),
    );

    expect(state.creates).toEqual([]);
    expect(state.deletes).toEqual([]);
    expect(result.fileName).toBe("Water plants 2026-10-27.md");
    expect(result.name).toBe("Water the ferns");
    expect(result.text).toContain("title: Water the ferns");
    expect(result.data?.title).toBe("Water the ferns");
  });

  it("leaves the old note in place when the save fails", async () => {
    state.failWrite = true;
    const item = task();

    await expect(
      saveTaskEdit(safAdapter, item, edit({ name: "New name" })),
    ).rejects.toThrow("disk full");

    // The half-written copy is gone and the old file is untouched.
    expect(state.writes).toHaveLength(0);
    expect(state.deletes).toEqual([NEW_URI]);
    expect(state.events).toEqual(["create", "delete"]);
    expect(item.uri).toBe(OLD_URI);
    expect(item.name).toBe("Call");
    expect(item.text).toContain("Old body.");
  });
});

describe("saveTaskEdit over a change from another device", () => {
  const PATH = "Tasks/Call.md";
  const text = (due: string | null, rule: string | null) =>
    [
      "---",
      'kind: "[[tasks]]"',
      "created: 2026-10-20",
      ...(due == null ? [] : [`due: ${due}`]),
      ...(rule == null ? [] : [`recurrence: ${rule}`]),
      "---",
      "",
      "Body.",
      "",
    ].join("\n");
  const row = (due: string | null, rule: string | null): TaskItem => ({
    id: "call",
    uri: `${MEMORY_ROOT}/${PATH}`,
    fileName: "Call.md",
    name: "Call",
    text: text(due, rule),
    data: {
      kind: "[[tasks]]",
      created: "2026-10-20",
      "alert weight": "quiet",
      ...(due == null ? {} : { due }),
      ...(rule == null ? {} : { recurrence: rule }),
    },
    body: "\nBody.\n",
  });
  const typed = (item: TaskItem, changes: Partial<TaskEdit>): TaskEdit => ({
    name: "Call",
    kind: "[[tasks]]",
    status: null,
    due: item.data?.due ?? null,
    recurrence: item.data?.recurrence ?? null,
    list: null,
    reminders: [],
    alertWeight: "quiet",
    body: item.body,
    ...changes,
  });

  it("fits their new repeat rule to the user's new date", async () => {
    const opened = row("2027-01-31", "FREQ=MONTHLY;BYMONTHDAY=-1");
    const vault = createMemoryVault({
      [PATH]: text("2027-01-31", "FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=-1"),
    });
    await saveTaskEdit(vault, opened, typed(opened, { due: "2027-02-15" }));

    expect(vault.hooks.read(PATH)).toBe(text("2027-02-15", "FREQ=MONTHLY;INTERVAL=2"));
  });

  it("fits the user's new repeat rule to their new date", async () => {
    const opened = row("2027-01-15", null);
    const vault = createMemoryVault({ [PATH]: text("2027-01-31", null) });
    await saveTaskEdit(vault, opened, typed(opened, { recurrence: "FREQ=MONTHLY" }));

    expect(vault.hooks.read(PATH)).toBe(text("2027-01-31", "FREQ=MONTHLY;BYMONTHDAY=-1"));
  });

  it("fits the user's last-day rule to a date that is not their month's last day", async () => {
    const opened = row("2027-01-31", null);
    const vault = createMemoryVault({ [PATH]: text("2027-02-15", null) });
    await saveTaskEdit(
      vault,
      opened,
      typed(opened, { recurrence: "FREQ=MONTHLY;BYMONTHDAY=-1" }),
    );

    expect(vault.hooks.read(PATH)).toBe(text("2027-02-15", "FREQ=MONTHLY"));
  });

  it("leaves their new date on a task the user makes a quest", async () => {
    const opened = row("2027-01-31", null);
    const vault = createMemoryVault({ [PATH]: text("2027-02-15", null) });
    await saveTaskEdit(vault, opened, typed(opened, { kind: "[[quests]]" }));

    expect(vault.hooks.read(PATH)).toBe(
      text("2027-02-15", null).replace("[[tasks]]", "[[quests]]"),
    );
  });

  it("keeps the last-day rule when the date only gets a time", async () => {
    const opened = row("2027-02-28", "FREQ=MONTHLY;BYMONTHDAY=-1");
    const vault = createMemoryVault({ [PATH]: opened.text });
    await saveTaskEdit(vault, opened, typed(opened, { due: "2027-02-28T09:00" }));

    expect(vault.hooks.read(PATH)).toBe(text("2027-02-28T09:00", "FREQ=MONTHLY;BYMONTHDAY=-1"));
  });

  it("leaves a rule alone when the user changed neither the rule nor the date", async () => {
    const opened = row("2027-01-31", "FREQ=MONTHLY");
    const vault = createMemoryVault({ [PATH]: opened.text });
    await saveTaskEdit(vault, opened, typed(opened, { alertWeight: "harsh" }));

    expect(vault.hooks.read(PATH)).toContain("recurrence: FREQ=MONTHLY\n");
  });

  it("carries their change into the new file on a rename", async () => {
    const opened = row(null, null);
    const vault = createMemoryVault({ [PATH]: text("2026-11-02", null) });
    const saved = await saveTaskEdit(vault, opened, typed(opened, { name: "Call Dad" }));

    expect(vault.hooks.files()).toEqual({ "Tasks/Call Dad.md": text("2026-11-02", null) });
    expect(saved.data?.due).toBe("2026-11-02");
  });

  it.each([
    ["a write", { alertWeight: "harsh" as const }, PATH],
    ["a rename", { name: "Call Dad" }, "Tasks/Call Dad.md"],
  ])("takes in a change that lands between the read and %s", async (_, changes, path) => {
    const opened = row(null, null);
    const vault = createMemoryVault({ [PATH]: opened.text });
    let reads = 0;
    const read = async (uri: string) => {
      reads += 1;
      if (reads === 2) {
        vault.hooks.write(PATH, text("2026-11-02", null));
      }
      return vault.read(uri);
    };
    await saveTaskEdit({ ...vault, read }, opened, typed(opened, changes));

    expect(vault.hooks.read(path)).toContain("due: 2026-11-02");
  });

  it("gives up after three tries on a note that keeps changing", async () => {
    const opened = row(null, null);
    const vault = createMemoryVault({ [PATH]: opened.text });
    let reads = 0;
    const read = async (uri: string) => {
      reads += 1;
      vault.hooks.write(PATH, `${opened.text}${reads}`);
      return vault.read(uri);
    };
    const save = saveTaskEdit({ ...vault, read }, opened, typed(opened, { alertWeight: "harsh" }));

    await expect(save).rejects.toBeInstanceOf(NoteChangedError);
    expect(reads).toBe(6);
    expect(vault.hooks.read(PATH)).toBe(`${opened.text}6`);
  });

  it("writes nothing onto a note it cannot read as a task", async () => {
    const opened = row(null, null);
    const broken = opened.text.replace("created: 2026-10-20", "created: soon");
    const vault = createMemoryVault({ [PATH]: broken });
    const save = saveTaskEdit(vault, opened, typed(opened, { alertWeight: "harsh" }));

    await expect(save).rejects.toThrow("no readable frontmatter");
    expect(vault.hooks.read(PATH)).toBe(broken);
  });
});

describe("saveTaskEdit on a deed", () => {
  const DEED_TEXT = [
    "---",
    'kind: "[[deeds]]"',
    'status: "[[active]]"',
    "created: 2026-09-12",
    "due: 2026-10-28",
    'parent deed: "[[Garden]]"',
    "categories:",
    '  - "[[digital]]"',
    "types:",
    '  - "[[project]]"',
    'after: "[[Order things]]"',
    "---",
    "",
    "Water the beds.",
    "",
  ].join("\n");

  function deed(): TaskItem & { data: DeedFrontmatter } {
    return {
      id: OLD_URI,
      uri: OLD_URI,
      fileName: "Water the beds.md",
      name: "Water the beds",
      folder: "deeds",
      text: DEED_TEXT,
      data: {
        kind: "[[deeds]]",
        status: "[[active]]",
        created: "2026-09-12",
        "alert weight": "quiet",
        due: "2026-10-28",
      },
      body: "\nWater the beds.\n",
    };
  }

  it("keeps the deed kind and every other property", async () => {
    state.fileText = DEED_TEXT;
    const result = await saveTaskEdit(
      safAdapter,
      deed(),
      edit({ name: "Water the beds", due: "2026-10-28", list: null, reminders: [] }),
    );

    const written = state.writes[0].text;
    expect(written).toContain('kind: "[[deeds]]"');
    expect(written).not.toContain('kind: "[[tasks]]"');
    expect(written).toContain("created: 2026-09-12");
    expect(written.match(/^created:/gm)).toHaveLength(1);
    expect(written).toContain('status: "[[active]]"');
    expect(written).toContain('parent deed: "[[Garden]]"');
    expect(written).toContain('categories:\n  - "[[digital]]"');
    expect(written).toContain('types:\n  - "[[project]]"');
    expect(written).toContain('after: "[[Order things]]"');
    expect(result.folder).toBe("deeds");
    expect(result.data?.kind).toBe("[[deeds]]");
  });

  it("puts a 1.4 deed's kind back and changes no other line", async () => {
    const legacy = DEED_TEXT.replace('kind: "[[deeds]]"', 'kind: "[[tasks]]"');
    state.fileText = legacy;
    const result = await saveTaskEdit(
      safAdapter,
      { ...deed(), text: legacy },
      edit({
        name: "Water the beds",
        due: "2026-10-28",
        list: null,
        reminders: [],
        body: "\nWater the beds.\n",
      }),
    );

    expect(state.writes[0].text).toBe(DEED_TEXT);
    expect(result.data?.kind).toBe("[[deeds]]");
  });

  it("writes Done with a completed date, in one write", async () => {
    state.fileText = DEED_TEXT;
    const result = await saveTaskEdit(
      safAdapter,
      deed(),
      edit({ name: "Water the beds", status: "[[done]]" }),
    );

    const written = state.writes[0].text;
    expect(state.writes).toHaveLength(1);
    expect(written).toContain('status: "[[done]]"');
    expect(written).toMatch(/^completed: \d{4}-\d{2}-\d{2}T/m);
    expect(result.data?.status).toBe("[[done]]");
    expect(result.data?.completed).toBeTruthy();
  });

  it("leaves a completed date alone when a deed that holds one becomes Done", async () => {
    const item = deed();
    state.fileText = item.text.replace("status:", "completed: 2026-10-24T09:00\nstatus:");
    const held = {
      ...item,
      text: state.fileText,
      data: { ...(item.data as DeedFrontmatter), completed: "2026-10-24T09:00" },
    };
    const result = await saveTaskEdit(
      safAdapter,
      held,
      edit({ name: "Water the beds", status: "[[done]]" }),
    );

    expect(result.data?.completed).toBe("2026-10-24T09:00");
    expect(result.data?.status).toBe("[[done]]");
  });

  it("leaves Done by removing the completed date", async () => {
    const doneText = DEED_TEXT.replace(
      "---\n",
      "---\ncompleted: 2026-10-26\n",
    ).replace('status: "[[active]]"', 'status: "[[done]]"');
    state.fileText = doneText;
    const item: TaskItem = {
      ...deed(),
      text: doneText,
      data: { ...deed().data!, status: "[[done]]", completed: "2026-10-26" },
    };

    const result = await saveTaskEdit(
      safAdapter,
      item,
      edit({ name: "Water the beds", status: "[[backlog]]" }),
    );

    const written = state.writes[0].text;
    expect(written).toContain('status: "[[backlog]]"');
    expect(written).not.toContain("completed:");
    expect(result.data?.completed).toBeUndefined();
  });
});
