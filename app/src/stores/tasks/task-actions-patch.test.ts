import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "js-yaml";

// The model runs 10,000 rounds in the test's 5 s budget. Every landed
// write also sends the app log a write breadcrumb, and 4,000 console
// lines cost more than the model does. The log is not what this test
// checks.
vi.mock("@/lib/breadcrumbs", () => ({ recordBreadcrumb: () => undefined }));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});
import type { VaultWriter } from "@/lib/vault/adapter";
import {
  MEMORY_ROOT,
  createMemoryVault,
  type MemoryVault,
} from "@/lib/vault/adapters/memory";
import { NoteChangedError } from "@/lib/vault/notes";
import {
  completeTask,
  dropTask,
  patchTaskNote,
  rescheduleTask,
  type ReadTask,
} from "./task-actions";
import { taskFromText } from "./task-notes";
import type { TaskItem, WorkPatch } from "@/types/task";

const TASKS = `${MEMORY_ROOT}/Tasks`;
const NOW = new Date(2026, 10, 25, 10, 0, 0);

function note(fields: Record<string, string>, list: string[] = []): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`);
  const reminders =
    list.length === 0 ? [] : ["reminders:", ...list.map((v) => `  - ${v}`)];
  return `---\nkind: "[[tasks]]"\ncreated: 2026-11-20\n${[...lines, ...reminders].join("\n")}\n---\nBody line.\n`;
}

function frontmatter(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return load(match[1]) as Record<string, unknown>;
}

function read(vault: MemoryVault, name: string): ReadTask {
  const uri = `${TASKS}/${name}`;
  const task = taskFromText(
    { id: uri, uri, fileName: name, name: name.replace(/\.md$/, "") },
    vault.hooks.read(`Tasks/${name}`) ?? "",
  );
  if (task == null || task.data == null) {
    throw new Error(`${name} did not read`);
  }
  return { ...task, data: task.data };
}

function pathOf(uri: string): string {
  return uri.slice(MEMORY_ROOT.length + 1);
}

/**
 * A vault where another app edits the note right after the next read of
 * it. The patch's own read gets a text the file no longer holds, so its
 * check has to see the edit and read the note again.
 */
function outsideVault(
  inner: MemoryVault,
  path: string,
  edit: (text: string) => string,
): VaultWriter {
  let done = false;
  return {
    ...inner,
    async read(uri) {
      const text = await inner.read(uri);
      if (!done && pathOf(uri) === path) {
        done = true;
        inner.hooks.write(path, edit(text));
      }
      return text;
    },
  };
}

const refusedLine = "Outside line.\n";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a patch another app races", () => {
  it("reads the note again after the outside edit, in completeTask", async () => {
    const plain = note({ title: "Call Mum", due: "2026-11-25T11:00" });
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const racing = outsideVault(vault, "Tasks/Call Mum.md", (text) => {
      return `${text}${refusedLine}`;
    });

    const done = await completeTask(racing, read(vault, "Call Mum.md"), {
      spawn: false,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(written).toContain(refusedLine);
    expect(frontmatter(written).completed).toBe("2026-11-25T10:00:00");
    expect(written).toBe(done.after.text);
  });

  it("reads the note again after the outside edit, in dropTask", async () => {
    const plain = note({ title: "Call Mum" });
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const racing = outsideVault(vault, "Tasks/Call Mum.md", (text) => {
      return `${text}${refusedLine}`;
    });

    await dropTask(racing, read(vault, "Call Mum.md"), {
      spawn: false,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(written).toContain(refusedLine);
    expect(frontmatter(written).status).toBe("[[dropped]]");
  });

  it("reads the note again after the outside edit, in rescheduleTask", async () => {
    const plain = note({ title: "Call Mum", due: "2026-11-25T09:00" });
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const racing = outsideVault(vault, "Tasks/Call Mum.md", (text) => {
      return `${text}${refusedLine}`;
    });

    await rescheduleTask(racing, read(vault, "Call Mum.md"), "2026-11-26T09:00");

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(written).toContain(refusedLine);
    expect(frontmatter(written).due).toBe("2026-11-26T09:00");
  });

  it("gives up after three reads when every check meets an edit", async () => {
    const plain = note({ title: "Call Mum" });
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    let reads = 0;
    const racing: VaultWriter = {
      ...vault,
      async read(uri) {
        reads += 1;
        const text = await vault.read(uri);
        if (reads % 2 === 1) {
          vault.hooks.write("Tasks/Call Mum.md", `${text}${refusedLine}`);
        }
        return text;
      },
    };

    await expect(
      patchTaskNote(racing, read(vault, "Call Mum.md"), {
        due: "2026-11-26T09:00",
      }),
    ).rejects.toBeInstanceOf(NoteChangedError);
    expect(reads).toBe(6);
  });
});

describe("the checked patch model", () => {
  const fields: [string, unknown][] = [
    ["title", "Call the vet"],
    ["due", "2026-12-01T09:00"],
    ["due", null],
    ["recurrence", "FREQ=WEEKLY"],
    ["recurrence", null],
    ["list", "[[Focus]]"],
    ["list", null],
    ["reminders", ["2026-12-01T09:00"]],
    ["reminders", null],
    ["order", 3],
    ["order", null],
    ["completed", "2026-11-25T09:00"],
    ["completed", null],
    ["series", "[[Garden]]"],
    ["blocked by", ["[[Fence]]"]],
    ["alert weight", "harsh"],
  ];

  function randomPatch(random: () => number): WorkPatch {
    const patch: Record<string, unknown> = {};
    const count = 1 + Math.floor(random() * 3);
    for (let n = 0; n < count; n += 1) {
      const [key, value] = fields[Math.floor(random() * fields.length)];
      patch[key] = value;
    }
    return patch as WorkPatch;
  }

  /** A seeded random source, so a failing round prints a seed to replay. */
  function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("keeps every outside line, and lands or fails after three tries, 10,000 rounds", async () => {
    const replay = Number(process.env.PATCH_MODEL_SEED);
    const seed = Number.isFinite(replay)
      ? replay
      : Math.floor(Math.random() * 2 ** 32);
    const random = seededRandom(seed);
    const base = note({ title: "Call Mum", due: "2026-11-25T11:00" }, [
      "2026-11-25T11:00",
    ]);
    const vault = createMemoryVault({ "Tasks/Call.md": base });
    let outside = 0;
    let reads = 0;
    const racing: VaultWriter = {
      ...vault,
      async read(uri) {
        reads += 1;
        const text = await vault.read(uri);
        // The patch's own read is the odd read of an attempt. The
        // outside writer lands right after it, between that read and
        // the write, so the check read has to see it.
        if (reads % 2 === 1 && random() < 0.5) {
          outside += 1;
          vault.hooks.write("Tasks/Call.md", `${text}Outside ${outside}.\n`);
        }
        return text;
      },
    };
    const before = read(vault, "Call.md");

    const same = (key: string, wanted: unknown, got: unknown): boolean => {
      if (wanted === null) {
        return got == null || (key === "alert weight" && got === "quiet");
      }
      if (Array.isArray(wanted)) {
        return (
          Array.isArray(got) &&
          wanted.length === got.length &&
          wanted.every((value, index) => value === got[index])
        );
      }
      return wanted === got;
    };

    const show = (message: string): never => {
      console.error(`${message}. Replay with PATCH_MODEL_SEED=${seed}`);
      throw new Error(`${message} (seed ${seed})`);
    };
    for (let round = 0; round < 10000; round += 1) {
      const patch = randomPatch(random);
      const started = vault.hooks.read("Tasks/Call.md") ?? "";
      const startBlock = started.slice(0, started.indexOf("\n---\n", 4));

      reads = 0;
      let failed: unknown = null;
      let after: TaskItem | null = null;
      try {
        after = (await patchTaskNote(racing, before, patch)).after;
      } catch (error) {
        failed = error;
      }

      if (failed == null) {
        for (const [key, wanted] of Object.entries(patch)) {
          const data = after?.data as Record<string, unknown> | null | undefined;
          if (!same(key, wanted, data?.[key])) {
            show(
              `round ${round}: ${key} is ${String(data?.[key])}, wanted ${String(wanted)}`,
            );
          }
        }
      } else {
        if (!(failed instanceof NoteChangedError) || reads !== 6) {
          show(`round ${round}: a failed patch read ${reads} times`);
        }
        const text = vault.hooks.read("Tasks/Call.md") ?? "";
        if (!text.startsWith(startBlock)) {
          show(`round ${round}: a failed patch changed the frontmatter`);
        }
      }
    }
    // Outside lines only accumulate, so a line lost to a stale write
    // leaves the final count short.
    const finalText = vault.hooks.read("Tasks/Call.md") ?? "";
    const kept = finalText.match(/^Outside \d+\.$/gm)?.length ?? 0;
    if (kept !== outside) {
      show(`${outside - kept} outside lines were lost`);
    }
  });
});
