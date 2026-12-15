import { describe, expect, it, vi } from "vitest";
import { NoteChangedError } from "@/lib/vault/notes";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import type { Press } from "@/lib/alerts/press-file";
import type { TaskEdit } from "@/types/task";
import { captureDraft } from "./capture-draft";

vi.mock("./reminder-sync", () => ({ ringsAt: () => true }));

import { createVaultTaskStore } from "./vault-store";

const TASKS = `${MEMORY_ROOT}/Tasks`;
const NOW = new Date(2026, 9, 24, 10, 0, 0);

const WATER = [
  "---",
  'kind: "[[tasks]]"',
  "created: 2026-10-20",
  "due: 2026-10-20",
  "recurrence: FREQ=WEEKLY",
  "---",
  "\nWater.\n",
].join("\n");

function press(taskId: string, kind: "done" | "drop"): Press {
  return {
    taskId,
    action: { kind },
    name: "Task",
    key: `${taskId}|${kind}`,
    at: NOW.getTime(),
  };
}

function edit(name: string, body: string): TaskEdit {
  return {
    name,
    due: null,
    recurrence: null,
    list: null,
    reminders: [],
    alertWeight: "quiet",
    body,
  };
}

describe("a row id is the note the store wrote", () => {
  it("names a captured row by its note, and a press on that id lands", async () => {
    const vault = createMemoryVault({ "Tasks/Other.md": WATER });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);

    const created = await store.create(
      captureDraft({ name: "Milk" }, { kind: "main" }),
    );

    expect(created.id).toBe(`${TASKS}/Milk.md`);
    const cold = createVaultTaskStore(vault);
    const applied = await cold.press(press(created.id, "done"));
    expect(applied?.after.data?.completed).toBeDefined();
    expect(vault.hooks.read("Tasks/Milk.md")).toContain("completed:");
  });

  it("names a spawned successor by its note, and a press on that id lands", async () => {
    const vault = createMemoryVault({ "Tasks/Water plants.md": WATER });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    await store.load();

    const ticked = await store.tick(`${TASKS}/Water plants.md`, {
      to: "done",
      spawn: true,
      at: NOW,
    });

    const successor = ticked.successor;
    expect(successor?.id).toBe(`${TASKS}/Water plants 2026-10-27.md`);
    const cold = createVaultTaskStore(vault);
    const applied = await cold.press(press(successor!.id, "drop"));
    expect(applied?.after.data?.status).toBe("[[dropped]]");
  });

  it("gives a renamed note the id of its new file", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": WATER });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    const [row] = (await store.load()).tasks;

    const written = await store.saveEdit(
      row.id,
      edit("Call Mum", "\nWater.\n"),
      row.rev,
    );

    expect(written.after.id).toBe(`${TASKS}/Call Mum.md`);
    const cold = createVaultTaskStore(vault);
    expect(await cold.press(press(written.after.id, "done"))).not.toBeNull();
    await expect(cold.press(press(row.id, "done"))).rejects.toThrow(
      "the note is gone",
    );
  });
});

describe("the editor's compare and set", () => {
  const LONG = `\n${"a".repeat(900)}\n`;
  const note = `---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n${LONG}`;

  it("refuses a same-length edit in the middle of the body", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": note });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    const [row] = (await store.load()).tasks;
    const middle = note.indexOf("a") + 450;
    vault.hooks.write(
      "Tasks/Call.md",
      `${note.slice(0, middle)}b${note.slice(middle + 1)}`,
    );

    await expect(
      store.saveEdit(row.id, edit("Call", "\nmine\n"), row.rev),
    ).rejects.toBeInstanceOf(NoteChangedError);
    expect(vault.hooks.read("Tasks/Call.md")).toContain("b");
    expect(vault.hooks.read("Tasks/Call.md")).not.toContain("mine");
  });

  it("saves over a note that is as the editor read it", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": note });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    const [row] = (await store.load()).tasks;

    await store.saveEdit(row.id, edit("Call", "\nmine\n"), row.rev);

    expect(vault.hooks.read("Tasks/Call.md")).toContain("mine");
  });
});

describe("delete and restore", () => {
  it("restores from the deleted task alone, on a store that never saw it", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": WATER });
    const first = createVaultTaskStore(vault, MEMORY_ROOT);
    const [row] = (await first.load()).tasks;
    const deleted = await first.remove(row.id);
    expect(vault.hooks.read("Tasks/Call.md")).toBeNull();

    const restored = await createVaultTaskStore(vault, MEMORY_ROOT).restore(
      deleted,
    );

    expect(vault.hooks.read("Tasks/Call.md")).toBe(WATER);
    expect(restored.id).toBe(row.id);
  });

  it("rejects a snapshot another store handed out", async () => {
    const vault = createMemoryVault({ "Tasks/Call.md": WATER });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    const [row] = (await store.load()).tasks;

    await expect(store.restore({ row, snapshot: null })).rejects.toThrow(
      "the deleted note is gone",
    );
  });
});

describe("an untick", () => {
  it("takes back the untouched next note without being shown any rows", async () => {
    const vault = createMemoryVault({ "Tasks/Water plants.md": WATER });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    await store.load();
    const id = `${TASKS}/Water plants.md`;
    const ticked = await store.tick(id, { to: "done", spawn: true, at: NOW });
    expect(vault.hooks.read("Tasks/Water plants 2026-10-27.md")).not.toBeNull();

    const reopened = await store.tick(id, {
      to: "open",
      spawn: false,
      at: NOW,
    });

    expect(reopened.removed?.id).toBe(ticked.successor?.id);
    expect(vault.hooks.read("Tasks/Water plants 2026-10-27.md")).toBeNull();
  });
});

describe("clearing completed tasks", () => {
  it("says the frontmatter no longer reads, not that the task was reopened", async () => {
    const done = WATER.replace(
      "---\n\nWater",
      "completed: 2026-10-21\n---\n\nWater",
    );
    const vault = createMemoryVault({
      "Tasks/Done.md": done,
      "Tasks/Other.md": done,
    });
    const store = createVaultTaskStore(vault, MEMORY_ROOT);
    const { tasks } = await store.load();
    vault.hooks.write("Tasks/Done.md", "no frontmatter now\n");

    const cleared = await store.clearCompleted(tasks);

    expect(cleared.notice).toBe(
      "1 of 2 completed tasks stayed: its frontmatter no longer reads",
    );
    expect(vault.hooks.read("Tasks/Other.md")).toBeNull();
  });
});
