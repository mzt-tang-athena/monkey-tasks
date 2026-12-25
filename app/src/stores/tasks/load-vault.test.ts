import { beforeEach, describe, expect, it, vi } from "vitest";

// The vault read on both adapters: the SAF adapter over a fake document
// provider, and the memory adapter.
vi.mock("expo-file-system/legacy", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.module;
});
vi.mock("expo-file-system", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.fileModule;
});

import { sharedFakeSaf as saf } from "@/testing/fake-saf";
import type { VaultWriter } from "@/lib/vault/adapter";
import { createMemoryVault, type MemoryVault } from "@/lib/vault/adapters/memory";
import { outsideWriterBeforeMakeFolder } from "@/lib/vault/adapters/outside-writer";
import { runInLane } from "@/lib/vault/lane";
import { safAdapter } from "@/lib/vault/adapters/saf";
import { SAMPLE_DAY, sampleSeed } from "@/lib/vault/sample/seed";
import { showsOn } from "@/lib/work-rules";
import { captureFolder, loadVault } from "./load-vault";

type Vault = { adapter: VaultWriter; root: string };

const subjects: {
  name: string;
  open(files: Record<string, string>): Promise<Vault>;
}[] = [
  {
    name: "memory",
    async open(files) {
      const adapter = createMemoryVault(files);
      return { adapter, root: (await adapter.savedRoot()) as string };
    },
  },
  {
    name: "SAF",
    async open(files) {
      saf.reset();
      for (const [path, text] of Object.entries(files)) {
        saf.put(path, text);
      }
      return {
        adapter: safAdapter,
        root: (await safAdapter.requestRoot()) as string,
      };
    },
  },
];

const task = '---\nkind: "[[tasks]]"\ncreated: 2026-10-20\n---\n';
const list = '---\nkind: "[[lists]]"\ncreated: 2026-10-20\n---\n';
const deed =
  '---\nkind: "[[deeds]]"\nstatus: "[[active]]"\ncreated: 2026-10-20\nparent deed: "[[Garden]]"\n---\n';
const reference =
  '---\nkind: "[[deeds]]"\nparent deed: "[[Garden]]"\n---\n';
const legacyDeed =
  '---\nkind: "[[tasks]]"\nstatus: "[[active]]"\ncreated: 2026-09-12\nparent deed: "[[Garden]]"\n---\n';
const deedWithoutCreated =
  '---\nkind: "[[deeds]]"\nstatus: "[[active]]"\n---\n';
const questWithoutDue =
  '---\nkind: "[[quests]]"\ncreated: 2026-10-20\n---\n';
const seriesWithDue =
  '---\nkind: "[[series]]"\ncreated: 2026-10-20\nmakes: "[[tasks]]"\ndue: 2026-10-28\n---\n';

/** Every file under the root, with its exact text: what the read sees
    and must leave alone. */
async function snapshot(vault: Vault): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  async function walk(uri: string, prefix: string): Promise<void> {
    for (const entry of await vault.adapter.list(uri)) {
      const path = `${prefix}${entry.name}`;
      if (entry.isFolder) {
        await walk(entry.uri, `${path}/`);
      } else {
        files[path] = await vault.adapter.read(entry.uri);
      }
    }
  }
  await walk(vault.root, "");
  return files;
}

beforeEach(() => {
  saf.reset();
});

describe.each(subjects)("loadVault on the $name adapter", (subject) => {
  // Ticket 0051: the read made the folder when its listing missed it,
  // so a slow listing left a second Tasks folder and an empty list.
  it("creates nothing when the root has no work folder", async () => {
    const vault = await subject.open({ "Inbox/Note.md": "a note" });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read).toEqual({ tasksDir: null, tasks: [], lists: [], broken: [] });
    expect(await vault.adapter.findFolder(vault.root, "Tasks")).toBeNull();
    expect(await vault.adapter.findFolder(vault.root, "Dock")).toBeNull();
    expect((await vault.adapter.list(vault.root)).map((entry) => entry.name)).toEqual([
      "Inbox",
    ]);
  });

  it("reads the task notes and the list notes in the Tasks folder", async () => {
    const vault = await subject.open({
      "Tasks/Call.md": task,
      "Tasks/Lists/Focus.md": list,
      "Tasks/Lists/Garden.md": '---\nkind: "[[list]]"\n---\n',
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasksDir).toBe(await vault.adapter.findFolder(vault.root, "Tasks"));
    expect(read.tasks.map((row) => row.name)).toEqual(["Call"]);
    expect(read.lists.map((item) => item.name)).toEqual(["Focus"]);
    expect(read.broken.map((item) => item.name)).toEqual(["Garden"]);
  });

  it("reads Dock and both old folders as one set of rows", async () => {
    const vault = await subject.open({
      "Dock/Call.md": task,
      "Tasks/Milk.md": task,
      "Deeds/Water the beds.md": deed,
      "Dock/Focus.md": list,
      "Tasks/Lists/Garden.md": list,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual([
      "Call",
      "Milk",
      "Water the beds",
    ]);
    expect(read.lists.map((item) => item.name)).toEqual(["Focus", "Garden"]);
    expect(read.broken).toEqual([]);
    // The row cache dates the rows by the folder they came from, and
    // Dock is where they live now.
    expect(read.tasksDir).toBe(await vault.adapter.findFolder(vault.root, "Dock"));
  });

  it("shows both rows when a name sits in Dock and an old folder", async () => {
    const vault = await subject.open({
      "Dock/Call.md": task.replace("2026-10-20", "2026-11-01"),
      "Tasks/Call.md": task,
      "Deeds/Call.md": deed,
    });

    const read = await loadVault(vault.adapter, vault.root);

    const dock = await vault.adapter.findFolder(vault.root, "Dock");
    const tasks = await vault.adapter.findFolder(vault.root, "Tasks");
    const deeds = await vault.adapter.findFolder(vault.root, "Deeds");
    expect(read.tasks.map((row) => row.name)).toEqual(["Call", "Call", "Call"]);
    // Each row keeps its own uri, so a write reaches one file.
    const uris = read.tasks.map((row) => row.uri);
    expect(new Set(uris).size).toBe(3);
    expect(uris[0].startsWith(dock ?? "no dock")).toBe(true);
    expect(uris[1].startsWith(tasks ?? "no tasks")).toBe(true);
    expect(uris[2].startsWith(deeds ?? "no deeds")).toBe(true);
    expect(read.tasks[0].data?.created).toBe("2026-11-01");
  });

  it("shows both list notes when a name sits in Dock and the old Lists folder", async () => {
    const vault = await subject.open({
      "Dock/Focus.md": list,
      "Tasks/Lists/Focus.md": list,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.lists.map((item) => item.name)).toEqual(["Focus", "Focus"]);
    expect(read.lists[0].uri).not.toBe(read.lists[1].uri);
  });

  it("keeps a broken Dock list and the old good copy", async () => {
    const vault = await subject.open({
      "Dock/Errands.md": '---\nkind: "[[lists]]"\ncreated:\n---\n',
      "Tasks/Lists/Errands.md": list,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.lists.map((item) => item.name)).toEqual(["Errands"]);
    expect(read.broken.map((item) => item.name)).toEqual(["Errands"]);
  });

  it("writes a capture into Tasks when the vault has no Dock", async () => {
    const vault = await subject.open({ "Tasks/Call.md": task });

    const folder = await captureFolder(vault.adapter, vault.root);

    expect(folder).toBe(await vault.adapter.findFolder(vault.root, "Tasks"));
    expect(await vault.adapter.findFolder(vault.root, "Dock")).toBeNull();
  });

  it("writes a capture into Dock when the vault has one", async () => {
    const vault = await subject.open({
      "Dock/Call.md": task,
      "Tasks/Old.md": task,
    });

    const folder = await captureFolder(vault.adapter, vault.root);

    expect(folder).toBe(await vault.adapter.findFolder(vault.root, "Dock"));
  });

  it("makes Tasks for a capture when the vault has neither folder", async () => {
    const vault = await subject.open({ "Inbox/Note.md": "a note" });

    const folder = await captureFolder(vault.adapter, vault.root);

    expect(folder).toBe(await vault.adapter.findFolder(vault.root, "Tasks"));
    expect(await vault.adapter.findFolder(vault.root, "Dock")).toBeNull();
  });

  it("writes a capture into the Tasks folder an outside writer made first", async () => {
    const vault = await subject.open({ "Inbox/Note.md": "a note" });
    const racing = outsideWriterBeforeMakeFolder(vault.adapter, () => {
      if (subject.name === "SAF") {
        saf.put("Tasks/Call.md", task);
      } else {
        (vault.adapter as MemoryVault).hooks.write("Tasks/Call.md", task);
      }
    });

    const folder = await runInLane("capture", racing, (writer) =>
      captureFolder(writer, vault.root),
    );

    expect(folder).toBe(await vault.adapter.findFolder(vault.root, "Tasks"));
    expect(await vault.adapter.findFolder(vault.root, "Tasks (1)")).toBeNull();
    expect(Object.keys(await snapshot(vault)).sort()).toEqual([
      "Inbox/Note.md",
      "Tasks/Call.md",
    ]);
  });

  it("reads deeds beside tasks and drops a deed with no status", async () => {
    const vault = await subject.open({
      "Tasks/Call.md": task,
      "Deeds/Water the beds.md": deed,
      "Deeds/Brainstorm.md": reference,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["Call", "Water the beds"]);
    expect(read.tasks.map((row) => row.folder)).toEqual([undefined, "deeds"]);
    expect(read.tasks[1].data?.status).toBe("[[active]]");
    expect(await vault.adapter.findFolder(vault.root, "Deeds")).not.toBeNull();
  });

  it("reads a deed the 1.4 app rewrote to the task kind", async () => {
    const vault = await subject.open({ "Deeds/Old shape.md": legacyDeed });
    const before = await snapshot(vault);

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["Old shape"]);
    expect(read.tasks[0].folder).toBe("deeds");
    expect(read.tasks[0].data?.kind).toBe("[[deeds]]");
    expect(read.tasks[0].data?.status).toBe("[[active]]");
    expect(showsOn(read.tasks[0], "board")).toBe(true);
    expect(await snapshot(vault)).toEqual(before);
  });

  it("reads a deed the 1.4 app rewrote after the move carried it to Dock", async () => {
    const vault = await subject.open({ "Dock/Old shape.md": legacyDeed });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["Old shape"]);
    expect(read.tasks[0].folder).toBeUndefined();
    expect(read.tasks[0].data?.kind).toBe("[[deeds]]");
    expect(showsOn(read.tasks[0], "board")).toBe(true);
  });

  it("keeps a deed with a status but no created date for repair", async () => {
    const vault = await subject.open({
      "Deeds/No date.md": deedWithoutCreated,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["No date"]);
    expect(read.tasks[0].data).toBeNull();
    expect(read.tasks[0].errors?.some((error) => error.startsWith("created:"))).toBe(
      true,
    );
  });

  it("keeps a quest with no due date and a series with one for repair", async () => {
    const vault = await subject.open({
      "Tasks/No due.md": questWithoutDue,
      "Tasks/With due.md": seriesWithDue,
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["No due", "With due"]);
    expect(read.tasks[0].errors?.some((error) => error.startsWith("due:"))).toBe(
      true,
    );
    expect(read.tasks[1].errors?.some((error) => error.startsWith("due:"))).toBe(
      true,
    );
  });

  it("keeps a quest's row and a series' row", async () => {
    const vault = await subject.open({
      "Tasks/Call.md": task,
      "Tasks/Draw.md":
        '---\nkind: "[[quests]]"\ncreated: 2026-10-20\ndue: 2026-10-28\n---\n',
      "Tasks/Read.md":
        '---\nkind: "[[series]]"\ncreated: 2026-10-20\nmakes: "[[tasks]]"\n---\n',
    });

    const read = await loadVault(vault.adapter, vault.root);

    expect(read.tasks.map((row) => row.name)).toEqual(["Call", "Draw", "Read"]);
    expect(read.tasks[1].data?.kind).toBe("[[quests]]");
    expect(read.tasks[2].data?.kind).toBe("[[series]]");
    expect(read.broken).toEqual([]);
  });

  it("reads without writing a byte, and makes no folder", async () => {
    const files = {
      "Tasks/Call.md": task,
      "Tasks/Lists/Focus.md": list,
      "Deeds/Water the beds.md": deed,
      "Deeds/Brainstorm.md": reference,
      "Journal/Daily/2026-10-20.md": "8:05\n- Woke up early\n",
    };
    const vault = await subject.open(files);
    const before = await snapshot(vault);

    await loadVault(vault.adapter, vault.root);

    expect(await snapshot(vault)).toEqual(before);
  });
});

describe("a vault with deeds only", () => {
  it("reads the deeds even with no Tasks folder, and makes none", async () => {
    const vault = createMemoryVault({ "Deeds/Water the beds.md": deed });
    const root = (await vault.savedRoot()) as string;

    const read = await loadVault(vault, root);

    expect(read.tasksDir).toBeNull();
    expect(read.tasks.map((row) => row.name)).toEqual(["Water the beds"]);
    expect(await vault.findFolder(root, "Tasks")).toBeNull();
  });
});

describe("the sample deed fixtures", () => {
  it("reads every deed and leaves each file byte-identical", async () => {
    const files = sampleSeed(["deeds"], SAMPLE_DAY);
    const vault = createMemoryVault(files);
    const root = (await vault.savedRoot()) as string;
    const before = vault.hooks.files();
    const deedPaths = Object.keys(files).filter((path) =>
      path.startsWith("Deeds/"),
    );

    const read = await loadVault(vault, root);

    expect(deedPaths).toHaveLength(2);
    expect(read.tasks.filter((row) => row.folder === "deeds")).toHaveLength(1);
    for (const path of deedPaths) {
      expect(vault.hooks.files()[path]).toBe(files[path]);
    }
    expect(vault.hooks.files()).toEqual(before);
  });
});
