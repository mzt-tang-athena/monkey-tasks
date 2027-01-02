import { describe, expect, it } from "vitest";
import { MEMORY_ROOT, createMemoryVault } from "./adapters/memory";
import { NoteChangedError, writeNoteIfUnchanged } from "./notes";
import { NoteTakenError, onlyThisNote } from "./only-this-note";

const CALL = `${MEMORY_ROOT}/Tasks/Call.md`;
const textOf = (created: string, ...lines: string[]) =>
  ["---", 'kind: "[[tasks]]"', `created: ${created}`, "---", "", ...lines, ""].join("\n");
const MINE = textOf("2026-10-20", "Ring Mum.", "Ask about Sunday.");
const TAKER = textOf("2026-10-21", "Plumber.");

function open(mine = MINE, others: Record<string, string> = {}) {
  const vault = createMemoryVault({ "Tasks/Call.md": mine, ...others });
  const rows = Object.entries(vault.hooks.files()).map(([path, text]) => ({
    uri: `${MEMORY_ROOT}/${path}`,
    text,
  }));
  return { vault, note: onlyThisNote(vault, rows.find(({ uri }) => uri === CALL)!, rows) };
}

describe("onlyThisNote", () => {
  it("reads and writes over an edit that another device made to the note", async () => {
    const { vault, note } = open();
    const edited = `${MINE}Bring cake.\n`;
    vault.hooks.write("Tasks/Call.md", edited);

    expect(await note.read(CALL)).toBe(edited);
    await writeNoteIfUnchanged(note, CALL, edited, MINE);

    expect(vault.hooks.read("Tasks/Call.md")).toBe(MINE);
  });

  it.each([
    ["a task", TAKER],
    ["a note that is no task", "# Shopping\n"],
  ])("refuses to read, write or remove %s that took the name", async (_what, taker) => {
    const { vault, note } = open();
    await note.read(CALL);
    vault.hooks.write("Tasks/Call.md", taker);

    await expect(note.read(CALL)).rejects.toBeInstanceOf(NoteTakenError);
    await expect(
      writeNoteIfUnchanged(note, CALL, MINE, `${MINE}More.\n`),
    ).rejects.toBeInstanceOf(NoteTakenError);
    await expect(note.remove(CALL)).rejects.toBeInstanceOf(NoteTakenError);

    expect(vault.hooks.read("Tasks/Call.md")).toBe(taker);
  });

  it("refuses a same-day note when the renamed one sits beside it", async () => {
    const { vault, note } = open();
    vault.hooks.write("Tasks/Call Mum.md", MINE);
    vault.hooks.write("Tasks/Call.md", textOf("2026-10-20", "Ring Mum."));

    await expect(note.read(CALL)).rejects.toBeInstanceOf(NoteTakenError);
  });

  const SECOND = "2026-10-20T09:00:15";

  it("refuses a copy that took the name of a note that names its second", async () => {
    const mine = textOf(SECOND, "Ring Mum.");
    const { vault, note } = open(mine);
    vault.hooks.write("Tasks/Call Mum.md", mine);
    vault.hooks.write("Tasks/Call.md", textOf(SECOND, "Ring Mum.", "Copy."));

    await expect(note.read(CALL)).rejects.toBeInstanceOf(NoteTakenError);
  });

  describe("beside a task of that day with a line in common", () => {
    const BINS = textOf("2026-10-20", "Ring Mum.", "Green one.");
    const edited = `${MINE}Bring cake.\n`;

    it.each([
      ["took the name", null],
      ["swapped names with it", MINE],
    ])("refuses that task when it %s", async (_what, left) => {
      const { vault, note } = open(MINE, { "Tasks/Bins.md": BINS });
      vault.hooks.write("Tasks/Call.md", BINS);
      await (left == null
        ? vault.remove(`${MEMORY_ROOT}/Tasks/Bins.md`)
        : vault.write(`${MEMORY_ROOT}/Tasks/Bins.md`, left));

      await expect(note.read(CALL)).rejects.toBeInstanceOf(NoteTakenError);
    });

    it("reads an edit that made the two notes alike", async () => {
      const { vault, note } = open(MINE, { "Tasks/Bins.md": edited });
      vault.hooks.write("Tasks/Call.md", edited);

      expect(await note.read(CALL)).toBe(edited);
    });
  });

  it("reads an edit beside a task of another folder that shares a line", async () => {
    const { vault, note } = open(MINE, { "Other/Tasks/Mum.md": MINE });
    const edited = MINE.replace("Ask about Sunday.", "Ask about Monday.");
    vault.hooks.write("Tasks/Call.md", edited);

    expect(await note.read(CALL)).toBe(edited);
  });

  it("removes a note that another device edited, once it has read the edit", async () => {
    const { vault, note } = open();
    vault.hooks.write("Tasks/Call.md", `${MINE}Bring cake.\n`);
    await note.read(CALL);
    await note.remove(CALL);

    expect(vault.hooks.files()).toEqual({});
  });

  it("does not remove an edit that it has not read", async () => {
    const { vault, note } = open();
    await note.read(CALL);
    vault.hooks.write("Tasks/Call.md", `${MINE}Bring cake.\n`);

    await expect(note.remove(CALL)).rejects.toBeInstanceOf(NoteChangedError);

    expect(vault.hooks.read("Tasks/Call.md")).toBe(`${MINE}Bring cake.\n`);
  });

  it("knows its own write, whatever that changed", async () => {
    const { vault, note } = open();
    const rewritten = textOf("2026-10-20", "Plumber.", "Kitchen tap.");
    await note.write(CALL, rewritten);

    expect(await note.read(CALL)).toBe(rewritten);
    await note.remove(CALL);
    expect(vault.hooks.files()).toEqual({});
  });

  it("leaves every other note to the vault", async () => {
    const { vault, note } = open();
    vault.hooks.write("Tasks/Milk.md", TAKER);

    expect(await note.read(`${MEMORY_ROOT}/Tasks/Milk.md`)).toBe(TAKER);
    await note.remove(`${MEMORY_ROOT}/Tasks/Milk.md`);

    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Call.md"]);
  });
});
