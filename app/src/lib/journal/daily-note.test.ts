import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryVault, MEMORY_ROOT } from "@/lib/vault/adapters/memory";
import { outsideWriterBeforeMakeFolder } from "@/lib/vault/adapters/outside-writer";
import { resetLane, runInLane } from "@/lib/vault/lane";
import { NoteChangedError } from "@/lib/vault/notes";
import { addressIn } from "@/testing/block-address";
import { editNote, readDailyNote } from "./daily-note";
import { readReference } from "./reference";

const day = "2026-10-26";
const path = "Journal/Daily/2026-10-26.md";
const append = { kind: "append" as const, time: "09:05", lines: ["one", "two"] };

const note = [
  "---",
  "banner: office.jpg",
  "---",
  "",
  "8:05",
  "- Woke up early",
  "- Coffee",
  "",
  "12:40",
  "- Ate: [[oatmeal]] with milk #food",
  "",
  "19:52",
  "- Went out for dessert",
  "- Plan the weekend hike",
  "",
  "![[daily.base]]",
  "",
].join("\n");

describe("readDailyNote", () => {
  it("reads a missing note as empty and creates nothing", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": "x" });
    expect(await readDailyNote(vault, MEMORY_ROOT, day)).toBe("");
    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Call.md"]);
  });

  it("reads the note byte for byte", async () => {
    const vault = createMemoryVault({ [path]: "8:00\r\n- up\r\n" });
    expect(await readDailyNote(vault, MEMORY_ROOT, day)).toBe("8:00\r\n- up\r\n");
  });
});

describe("editNote", () => {
  it("creates the folders and the note on the first save", async () => {
    const vault = createMemoryVault({});
    const result = await editNote(vault, MEMORY_ROOT, {
      day,
      base: "",
      edit: append,
    });
    expect(result).toEqual({ text: "09:05\n- one\n- two\n", outcome: "written" });
    expect(vault.hooks.files()).toEqual({ [path]: "09:05\n- one\n- two\n" });
  });

  it("appends to the existing note before its embed", async () => {
    const vault = createMemoryVault({ [path]: "8:00\n- up\n\n![[daily.base]]\n" });
    await editNote(vault, MEMORY_ROOT, { day, base: "8:00\n- up\n\n![[daily.base]]\n", edit: append });
    expect(vault.hooks.read(path)).toBe(
      "8:00\n- up\n\n09:05\n- one\n- two\n\n![[daily.base]]\n",
    );
  });

  it("appends to the note that won a create race and drops its own copy", async () => {
    let raced = false;
    const vault = createMemoryVault(
      {},
      {
        fail(op) {
          if (op === "create" && !raced) {
            raced = true;
            vault.hooks.write(path, "8:00\n- from obsidian\n");
          }
          return null;
        },
      },
    );
    await editNote(vault, MEMORY_ROOT, { day, base: "", edit: append });
    expect(vault.hooks.files()).toEqual({
      [path]: "8:00\n- from obsidian\n\n09:05\n- one\n- two\n",
    });
  });

  it("refuses to write over a change made since the page was read", async () => {
    const vault = createMemoryVault({ [path]: "8:00\n- up\n" });
    await expect(
      editNote(vault, MEMORY_ROOT, {
        day,
        base: "8:00\n- up\n- older page\n",
        edit: append,
      }),
    ).rejects.toBeInstanceOf(NoteChangedError);
    expect(vault.hooks.read(path)).toBe("8:00\n- up\n");
  });

  it("stops a block edit whose block is gone", async () => {
    const vault = createMemoryVault({ [path]: "12:40\n- ate\n" });
    const result = await editNote(vault, MEMORY_ROOT, {
      day,
      base: "12:40\n- ate\n",
      edit: {
        kind: "block",
        at: addressIn("8:05\n- woke\n\n12:40\n- ate\n", 0),
        lines: ["up"],
      },
    });
    expect(result.outcome).toBe("stale");
    expect(vault.hooks.read(path)).toBe("12:40\n- ate\n");
  });

  it("rewrites one line of the note and no other", async () => {
    const vault = createMemoryVault({ [path]: note });
    await editNote(vault, MEMORY_ROOT, {
      day,
      base: note,
      edit: {
        kind: "block",
        at: addressIn(note, 2),
        lines: ["Went out for dessert with friends", "Plan the weekend hike"],
      },
    });

    const after = vault.hooks.read(path) as string;
    expect(after).toBe(
      note.replace("- Went out for dessert\n", "- Went out for dessert with friends\n"),
    );
    const beforeLines = note.split("\n");
    const afterLines = after.split("\n");
    expect(afterLines).toHaveLength(beforeLines.length);
    expect(afterLines.filter((line, index) => line !== beforeLines[index])).toEqual([
      "- Went out for dessert with friends",
    ]);
  });

  it("deletes one line and keeps every other byte", async () => {
    const vault = createMemoryVault({ [path]: note });
    await editNote(vault, MEMORY_ROOT, {
      day,
      base: note,
      edit: { kind: "block", at: addressIn(note, 0), lines: ["Woke up early"] },
    });
    expect(vault.hooks.read(path)).toBe(note.replace("- Coffee\n", ""));
  });

  it("deletes a block that lost its last bullet", async () => {
    const vault = createMemoryVault({ [path]: note });
    await editNote(vault, MEMORY_ROOT, {
      day,
      base: note,
      edit: { kind: "block", at: addressIn(note, 1), lines: [] },
    });
    expect(vault.hooks.read(path)).toBe(
      note.replace("12:40\n- Ate: [[oatmeal]] with milk #food\n\n", ""),
    );
  });

  it("writes a line the operator added under an old block", async () => {
    const vault = createMemoryVault({ [path]: note });
    await editNote(vault, MEMORY_ROOT, {
      day,
      base: note,
      edit: {
        kind: "block",
        at: addressIn(note, 0),
        lines: ["Woke up early", "Coffee", "Read the news"],
      },
    });
    expect(vault.hooks.read(path)).toBe(
      note.replace("- Coffee\n", "- Coffee\n- Read the news\n"),
    );
  });
});

describe("editNote when another app makes a folder first", () => {
  beforeEach(resetLane);

  it("saves into the Journal folder that won, in the lane", async () => {
    const vault = createMemoryVault({});
    const racing = outsideWriterBeforeMakeFolder(vault, () =>
      vault.hooks.write("Journal/Daily/2026-10-25.md", "8:00\n- yesterday\n"),
    );

    const result = await runInLane("journal edit", racing, (writer) =>
      editNote(writer, MEMORY_ROOT, { day, base: "", edit: append }),
    );

    expect(result).toEqual({ text: "09:05\n- one\n- two\n", outcome: "written" });
    expect(vault.hooks.files()).toEqual({
      "Journal/Daily/2026-10-25.md": "8:00\n- yesterday\n",
      [path]: "09:05\n- one\n- two\n",
    });
  });

  it("saves into the Daily folder that won, in the lane", async () => {
    const vault = createMemoryVault({ "Journal/Keep.md": "keep" });
    const racing = outsideWriterBeforeMakeFolder(vault, () =>
      vault.hooks.write("Journal/Daily/2026-10-25.md", "8:00\n- yesterday\n"),
    );

    await runInLane("journal edit", racing, (writer) =>
      editNote(writer, MEMORY_ROOT, { day, base: "", edit: append }),
    );

    expect(vault.hooks.files()).toEqual({
      "Journal/Daily/2026-10-25.md": "8:00\n- yesterday\n",
      "Journal/Keep.md": "keep",
      [path]: "09:05\n- one\n- two\n",
    });
  });
});

describe("readReference", () => {
  it("reads the body below the frontmatter", async () => {
    const vault = createMemoryVault({ "References/oatmeal.md": "---\nkind: food\n---\nRolled oats.\n" });
    expect(await readReference(vault, MEMORY_ROOT, "Oatmeal")).toBe("Rolled oats.\n");
  });

  it("answers null for a missing note", async () => {
    const vault = createMemoryVault({});
    expect(await readReference(vault, MEMORY_ROOT, "oatmeal")).toBeNull();
  });
});
