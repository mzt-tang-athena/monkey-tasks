import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { load } from "js-yaml";
import { MEMORY_ROOT, createMemoryVault } from "@/lib/vault/adapters/memory";
import type { VaultWriter } from "@/lib/vault/adapter";
import {
  SuccessorKeptError,
  completeTask,
  dropTask,
  rescheduleTask,
  statusFor,
  type ReadTask,
} from "./task-actions";
import { taskIsDropped } from "@/lib/work-rules";
import { taskFromText } from "./task-notes";
import type { TaskItem } from "@/types/task";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles: files } = await import("@/testing/fake-app-files");
  return { File: files.File, Directory: files.Directory, Paths: { document: files.document } };
});

const TASKS = `${MEMORY_ROOT}/Tasks`;

const NOW = new Date(2026, 10, 25, 10, 0, 0);

function note(fields: Record<string, string>, list: string[] = []): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`);
  const reminders =
    list.length === 0 ? [] : ["reminders:", ...list.map((v) => `  - ${v}`)];
  return `---\nkind: "[[tasks]]"\ncreated: 2026-11-20\n${[...lines, ...reminders].join("\n")}\n---\nBody line.\n`;
}

function deedNote(fields: Record<string, string>, list: string[] = []): string {
  return note(fields, list).replace(
    'kind: "[[tasks]]"',
    'kind: "[[deeds]]"',
  );
}

function questNote(fields: Record<string, string>, list: string[] = []): string {
  return note(fields, list).replace(
    'kind: "[[tasks]]"',
    'kind: "[[quests]]"',
  );
}

function frontmatter(text: string): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!match) {
    throw new Error("no frontmatter block");
  }
  return load(match[1]) as Record<string, unknown>;
}

function read(
  vault: ReturnType<typeof createMemoryVault>,
  name: string,
  folder?: TaskItem["folder"],
): ReadTask {
  const uri = `${TASKS}/${name}`;
  const task = taskFromText(
    {
      id: uri,
      uri,
      fileName: name,
      name: name.replace(/\.md$/, ""),
      ...(folder == null ? {} : { folder }),
    },
    vault.hooks.read(`Tasks/${name}`) ?? "",
  );
  if (task == null || task.data == null) {
    throw new Error(`${name} did not read`);
  }
  return { ...task, data: task.data };
}

const plain = note({ title: "Call Mum", due: "2026-11-25T11:00" }, [
  "2026-11-25T11:00",
]);
const daily = note(
  { title: "Stretch", due: "2026-11-25T08:00", recurrence: "FREQ=DAILY" },
  ["2026-11-25T08:00"],
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("statusFor", () => {
  function deed(status: string | undefined): ReadTask {
    const text = deedNote(
      status == null ? { title: "Bed" } : { title: "Bed", status },
    );
    const vault = createMemoryVault({ "Tasks/Bed.md": text });
    return read(vault, "Bed.md");
  }

  it("marks a deed done on a tick", () => {
    expect(statusFor(deed('"[[someday]]"'), "done")).toBe("[[done]]");
  });

  it.each(["[[done]]", "[[someday]]", "[[backlog]]", "[[dropped]]"])(
    "returns a deed read as %s to active on a reopen",
    (status) => {
      expect(statusFor(deed(`"${status}"`), "open")).toBe("[[active]]");
    },
  );

  it("writes no status for a plain task", () => {
    const vault = createMemoryVault({
      "Tasks/Bed.md": note({ title: "Bed" }),
    });
    const plain = read(vault, "Bed.md");
    expect(statusFor(plain, "done")).toBeUndefined();
    expect(statusFor(plain, "open")).toBeUndefined();
  });
});

describe("completeTask", () => {
  it("writes completed to the local second and nothing else", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });

    const done = await completeTask(vault, read(vault, "Call Mum.md"), {
      spawn: true,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(frontmatter(written).completed).toBe("2026-11-25T10:00:00");
    expect(written).toBe(done.after.text);
    expect(written.replace(/completed: .*\n/, "")).toBe(plain);
    expect(done.successor).toBeUndefined();
    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Call Mum.md"]);
  });

  it("ticks a deed the 1.4 app rewrote, and puts its kind back", async () => {
    const legacy = deedNote({ title: "Water", status: '"[[active]]"' }).replace(
      'kind: "[[deeds]]"',
      'kind: "[[tasks]]"',
    );
    const vault = createMemoryVault({ "Tasks/Water.md": legacy });

    const done = await completeTask(vault, read(vault, "Water.md", "deeds"), {
      spawn: false,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Water.md") ?? "";
    expect(written).toBe(
      legacy
        .replace('kind: "[[tasks]]"', 'kind: "[[deeds]]"')
        .replace('status: "[[active]]"', 'status: "[[done]]"')
        .replace("\n---\n", "\ncompleted: 2026-11-25T10:00:00\n---\n"),
    );
    expect(written).toBe(done.after.text);
    expect(done.after.data?.kind).toBe("[[deeds]]");
  });

  it("makes the next occurrence of a repeating task, due on the rule's next date", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });

    const done = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(["Stretch.md"]),
    });

    expect(done.successor?.fileName).toBe("Stretch 2026-11-26.md");
    const next = frontmatter(
      vault.hooks.read("Tasks/Stretch 2026-11-26.md") ?? "",
    );
    expect(next.due).toBe("2026-11-26T08:00");
    expect(next.recurrence).toBe("FREQ=DAILY");
    expect(next["recurrence previous"]).toBe("[[Stretch]]");
    expect(next.reminders).toEqual(["2026-11-26T08:00"]);
    expect(frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "").completed).toBe(
      "2026-11-25T10:00:00",
    );
  });

  it("moves a skipped weekly quest to today, then spawns next week's quest", async () => {
    const skipped = questNote({
      title: "Figure drawing",
      due: "2026-11-18T19:00",
      recurrence: "FREQ=WEEKLY",
    });
    const vault = createMemoryVault({ "Dock/Figure drawing.md": skipped });
    const uri = `${MEMORY_ROOT}/Dock/Figure drawing.md`;
    const before = taskFromText(
      { id: uri, uri, fileName: "Figure drawing.md", name: "Figure drawing" },
      skipped,
    ) as ReadTask;

    const done = await completeTask(vault, before, {
      spawn: true,
      taken: new Set(["Figure drawing.md"]),
    });

    const own = frontmatter(
      vault.hooks.read("Dock/Figure drawing.md") ?? "",
    );
    expect(own.due).toBe("2026-11-25T19:00");
    expect(own.completed).toBe("2026-11-25T10:00:00");
    expect(own.status).toBeUndefined();
    expect(own.kind).toBe("[[quests]]");

    expect(done.successor?.fileName).toBe("Figure drawing 2026-12-02.md");
    const next = frontmatter(
      vault.hooks.read("Dock/Figure drawing 2026-12-02.md") ?? "",
    );
    expect(next.kind).toBe("[[quests]]");
    expect(next.due).toBe("2026-12-02T19:00");
    expect(next.status).toBeUndefined();
    expect(next.reminders ?? []).toEqual([]);
  });

  it("shifts a quest's own reminders with its due and adds none", async () => {
    const quest = questNote(
      {
        title: "Figure drawing",
        due: "2026-11-18T19:00",
        recurrence: "FREQ=WEEKLY",
      },
      ["2026-11-18T18:30"],
    );
    const vault = createMemoryVault({ "Dock/Figure drawing.md": quest });
    const uri = `${MEMORY_ROOT}/Dock/Figure drawing.md`;
    const before = taskFromText(
      { id: uri, uri, fileName: "Figure drawing.md", name: "Figure drawing" },
      quest,
    ) as ReadTask;

    await completeTask(vault, before, {
      spawn: true,
      taken: new Set(["Figure drawing.md"]),
    });

    const next = frontmatter(
      vault.hooks.read("Dock/Figure drawing 2026-12-02.md") ?? "",
    );
    expect(next.reminders).toEqual(["2026-12-02T18:30"]);
  });

  it("makes the next occurrence in the note's own folder", async () => {
    const vault = createMemoryVault({ "Dock/Stretch.md": daily });
    const uri = `${MEMORY_ROOT}/Dock/Stretch.md`;
    const before = taskFromText(
      { id: uri, uri, fileName: "Stretch.md", name: "Stretch" },
      daily,
    ) as ReadTask;

    const done = await completeTask(vault, before, {
      spawn: true,
      taken: new Set(["Stretch.md"]),
    });

    // A Dock note spawns into Dock. The old folder is never written.
    expect(done.successor?.uri).toBe(`${MEMORY_ROOT}/Dock/Stretch 2026-11-26.md`);
    expect(vault.hooks.read("Dock/Stretch 2026-11-26.md")).not.toBeNull();
    expect(vault.hooks.read("Tasks/Stretch 2026-11-26.md")).toBeNull();
  });

  it("makes no next occurrence when asked not to", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });

    await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: false,
      taken: new Set(),
    });

    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Stretch.md"]);
  });

  it("keeps a next note a failed first try made, and only completes", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const first = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });
    vault.hooks.write("Tasks/Stretch.md", daily);

    const retry = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });

    expect(retry.successor?.uri).toBe(first.successor?.uri);
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
  });

  it("leaves the note as it was when the write fails", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    vault.hooks.failNext("write", "Call Mum.md");

    await expect(
      completeTask(vault, read(vault, "Call Mum.md"), {
        spawn: true,
        taken: new Set(),
      }),
    ).rejects.toThrow("write failed: Call Mum.md");

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
  });

  it("keeps a write another app made after the read, by reading again", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const before = read(vault, "Call Mum.md");
    const elsewhere = `${plain}Edited elsewhere.\n`;
    vault.hooks.write("Tasks/Call Mum.md", elsewhere);

    const done = await completeTask(vault, before, {
      spawn: true,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(written).toBe(done.after.text);
    expect(written).toContain("Edited elsewhere.\n");
    expect(frontmatter(written).completed).toBe("2026-11-25T10:00:00");
  });

  it("keeps a write another app made while the next note was made", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const before = read(vault, "Stretch.md");
    const elsewhere = `${daily}Edited elsewhere.\n`;
    vault.hooks.write("Tasks/Stretch.md", elsewhere);

    const done = await completeTask(vault, before, {
      spawn: true,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Stretch.md") ?? "";
    expect(written).toBe(done.after.text);
    expect(written).toContain("Edited elsewhere.\n");
    expect(frontmatter(written).completed).toBe("2026-11-25T10:00:00");
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
  });

  it("takes the next note back when the completion fails", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    vault.hooks.failNext("write", "Stretch.md");

    await expect(
      completeTask(vault, read(vault, "Stretch.md"), {
        spawn: true,
        taken: new Set(),
      }),
    ).rejects.toThrow("write failed: Stretch.md");

    expect(vault.hooks.files()).toEqual({ "Tasks/Stretch.md": daily });
  });

  it("names the next note it could not take back", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    vault.hooks.failNext("write", "Stretch.md");
    vault.hooks.failNext("remove", "Stretch 2026-11-26.md");

    const failure = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SuccessorKeptError);
    expect((failure as SuccessorKeptError).successor.fileName).toBe(
      "Stretch 2026-11-26.md",
    );
    expect(vault.hooks.read("Tasks/Stretch 2026-11-26.md")).not.toBeNull();
  });
});

describe("dropTask", () => {
  it("turns a task into a dropped deed, with no completed date", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });

    const dropped = await dropTask(vault, read(vault, "Call Mum.md"), {
      spawn: true,
      taken: new Set(),
    });

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(frontmatter(written).kind).toBe("[[deeds]]");
    expect(frontmatter(written).status).toBe("[[dropped]]");
    expect(frontmatter(written).completed).toBeUndefined();
    expect(written).toBe(dropped.after.text);
    expect(written.replace(/status: .*\n/, "")).not.toBe(plain);
    expect(dropped.successor).toBeUndefined();
    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Call Mum.md"]);
    expect(taskIsDropped(read(vault, "Call Mum.md").data)).toBe(true);
  });

  it("replaces a deed's status", async () => {
    const deed = deedNote({
      title: "Call Mum",
      status: '"[[active]]"',
      due: "2026-11-25T11:00",
    });
    const vault = createMemoryVault({ "Tasks/Call Mum.md": deed });

    await dropTask(vault, read(vault, "Call Mum.md"), {
      spawn: true,
      taken: new Set(),
    });

    expect(
      frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "").status,
    ).toBe("[[dropped]]");
  });

  it("skips one occurrence: the next note is made and this one is dropped", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });

    const dropped = await dropTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(["Stretch.md"]),
    });

    expect(dropped.successor?.fileName).toBe("Stretch 2026-11-26.md");
    const next = frontmatter(
      vault.hooks.read("Tasks/Stretch 2026-11-26.md") ?? "",
    );
    expect(next.due).toBe("2026-11-26T08:00");
    expect(next["recurrence previous"]).toBe("[[Stretch]]");
    expect(next.status).toBeUndefined();
    const skipped = frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "");
    expect(skipped.status).toBe("[[dropped]]");
    expect(skipped.completed).toBeUndefined();
  });

  it("takes the next note back when the drop fails", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    vault.hooks.failNext("write", "Stretch.md");

    await expect(
      dropTask(vault, read(vault, "Stretch.md"), {
        spawn: true,
        taken: new Set(["Stretch.md"]),
      }),
    ).rejects.toThrow();

    expect(Object.keys(vault.hooks.files())).toEqual(["Tasks/Stretch.md"]);
    expect(vault.hooks.read("Tasks/Stretch.md")).toBe(daily);
  });
});

describe("rescheduleTask", () => {
  it("moves the due and its one reminder to the target", async () => {
    const vault = createMemoryVault({
      "Tasks/Call Mum.md": note({ title: "Call Mum", due: "2026-11-25T09:00" }, [
        "2026-11-25T08:30",
        "2026-11-25T09:00",
      ]),
    });

    const moved = await rescheduleTask(
      vault,
      read(vault, "Call Mum.md"),
      "2026-11-26T09:00",
    );

    const fields = frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "");
    expect(fields.due).toBe("2026-11-26T09:00");
    expect(fields.reminders).toEqual(["2026-11-26T09:00"]);
    expect(fields.completed).toBeUndefined();
    expect(moved.after.data?.due).toBe("2026-11-26T09:00");
    expect(moved.after.data?.reminders).toEqual(["2026-11-26T09:00"]);
  });

  it("gives a task with no due a due and a reminder", async () => {
    const vault = createMemoryVault({
      "Tasks/Call Mum.md": note({ title: "Call Mum" }),
    });

    await rescheduleTask(vault, read(vault, "Call Mum.md"), "2026-11-25T12:00");

    const fields = frontmatter(vault.hooks.read("Tasks/Call Mum.md") ?? "");
    expect(fields.due).toBe("2026-11-25T12:00");
    expect(fields.reminders).toEqual(["2026-11-25T12:00"]);
  });

  it("moves a month-end rule to the new due day, and keeps it on the same day", async () => {
    const rent = note({
      title: "Rent",
      due: "2026-11-30T09:00",
      recurrence: "FREQ=MONTHLY;BYMONTHDAY=-1",
    });
    const vault = createMemoryVault({ "Tasks/Rent.md": rent });

    await rescheduleTask(vault, read(vault, "Rent.md"), "2026-11-30T17:00");
    const sameDay = frontmatter(vault.hooks.read("Tasks/Rent.md") ?? "");
    expect(sameDay.due).toBe("2026-11-30T17:00");
    expect(sameDay.recurrence).toBe("FREQ=MONTHLY;BYMONTHDAY=-1");

    await rescheduleTask(vault, read(vault, "Rent.md"), "2026-12-01T09:00");
    const moved = frontmatter(vault.hooks.read("Tasks/Rent.md") ?? "");
    expect(moved.due).toBe("2026-12-01T09:00");
    expect(moved.recurrence).toBe("FREQ=MONTHLY");
  });

  it("keeps a note another app changed since it was read, by reading again", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    const before = read(vault, "Call Mum.md");
    vault.hooks.write("Tasks/Call Mum.md", `${plain}\nEdited elsewhere.\n`);

    const moved = await rescheduleTask(vault, before, "2026-11-26T09:00");

    const written = vault.hooks.read("Tasks/Call Mum.md") ?? "";
    expect(written).toBe(moved.after.text);
    expect(written).toContain("Edited elsewhere.\n");
    expect(frontmatter(written).due).toBe("2026-11-26T09:00");
  });

  it("leaves the note as it was when the write fails", async () => {
    const vault = createMemoryVault({ "Tasks/Call Mum.md": plain });
    vault.hooks.failNext("write", "Call Mum.md");

    await expect(
      rescheduleTask(vault, read(vault, "Call Mum.md"), "2026-11-26T09:00"),
    ).rejects.toThrow("write failed: Call Mum.md");

    expect(vault.hooks.read("Tasks/Call Mum.md")).toBe(plain);
  });
});

describe("a tick that already made its next note", () => {
  it("finds that note instead of making a second one", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const first = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });
    // A kill between the next note and the completion leaves the task
    // open on disk with its next note beside it.
    vault.hooks.write("Tasks/Stretch.md", daily);

    const second = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });

    expect(second.successor?.uri).toBe(first.successor?.uri);
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "").completed).toBe(
      "2026-11-25T10:00:00",
    );
  });

  it("finds it for a dropped task too", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const first = await dropTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });
    vault.hooks.write("Tasks/Stretch.md", daily);

    const second = await dropTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });

    expect(second.successor?.uri).toBe(first.successor?.uri);
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
    expect(frontmatter(vault.hooks.read("Tasks/Stretch.md") ?? "").status).toBe(
      "[[dropped]]",
    );
  });

  it("skips a candidate linked to another task and makes the next counter", async () => {
    const other = note({
      title: "Stretch",
      due: "2026-11-26T08:00",
      recurrence: "FREQ=DAILY",
      "recurrence previous": '"[[Other]]"',
    });
    const vault = createMemoryVault({
      "Tasks/Stretch.md": daily,
      "Tasks/Stretch 2026-11-26.md": other,
    });

    const done = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(["Stretch.md"]),
    });

    expect(done.successor?.fileName).toBe("Stretch 2026-11-26 2.md");
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26 2.md",
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
  });

  it("skips a candidate that vanished before its read", async () => {
    const next = note({
      title: "Stretch",
      due: "2026-11-26T08:00",
      recurrence: "FREQ=DAILY",
      "recurrence previous": '"[[Stretch]]"',
    });
    const vault = createMemoryVault({
      "Tasks/Stretch.md": daily,
      "Tasks/Stretch 2026-11-26.md": "gone\n",
      "Tasks/Stretch 2026-11-26 2.md": next,
    });
    let removed = false;
    const racing: VaultWriter = {
      ...vault,
      async read(uri) {
        if (!removed && uri.endsWith("/Stretch 2026-11-26.md")) {
          removed = true;
          await vault.remove(uri);
        }
        return vault.read(uri);
      },
    };

    const done = await completeTask(racing, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(["Stretch.md"]),
    });

    expect(done.successor?.fileName).toBe("Stretch 2026-11-26 2.md");
  });

  it("reports a read that fails while the candidate is still there", async () => {
    const vault = createMemoryVault({
      "Tasks/Stretch.md": daily,
      "Tasks/Stretch 2026-11-26.md": "candidate\n",
    });
    const failing: VaultWriter = {
      ...vault,
      async read(uri) {
        if (uri.endsWith("/Stretch 2026-11-26.md")) {
          throw new Error("SAF read failed");
        }
        return vault.read(uri);
      },
    };

    await expect(
      completeTask(failing, read(vault, "Stretch.md"), {
        spawn: true,
        taken: new Set(["Stretch.md"]),
      }),
    ).rejects.toThrow("SAF read failed");

    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
  });

  it("keeps the first counter match when a hand copy carries the link", async () => {
    const vault = createMemoryVault({ "Tasks/Stretch.md": daily });
    const first = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });
    const copied = `${first.successor?.text ?? ""}`;
    vault.hooks.write("Tasks/Stretch 2026-11-26 2.md", copied);
    vault.hooks.write("Tasks/Stretch.md", daily);

    const second = await completeTask(vault, read(vault, "Stretch.md"), {
      spawn: true,
      taken: new Set(),
    });

    expect(second.successor?.fileName).toBe("Stretch 2026-11-26.md");
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Tasks/Stretch 2026-11-26 2.md",
      "Tasks/Stretch 2026-11-26.md",
      "Tasks/Stretch.md",
    ]);
  });
});

describe("a tick on an evergreen", () => {
  it("writes completed and no due, and the note still reads", async () => {
    const series = note({
      title: "Study an artist",
      makes: '"[[tasks]]"',
    }).replace('kind: "[[tasks]]"', 'kind: "[[series]]"');
    const vault = createMemoryVault({ "Dock/Study an artist.md": series });
    const uri = `${MEMORY_ROOT}/Dock/Study an artist.md`;
    const before = taskFromText(
      {
        id: uri,
        uri,
        fileName: "Study an artist.md",
        name: "Study an artist",
      },
      series,
    ) as ReadTask;

    await completeTask(vault, before, { spawn: false, taken: new Set() });

    const written = vault.hooks.read("Dock/Study an artist.md") ?? "";
    expect(written).toContain("completed:");
    expect(written).not.toContain("due:");
    expect(
      taskFromText(
        { id: uri, uri, fileName: "Study an artist.md", name: "Study an artist" },
        written,
      )?.data?.completed,
    ).toBe("2026-11-25T10:00:00");
  });
});

describe("a tick's time", () => {
  it("names the same quest day on a retry a day later", async () => {
    const quest = questNote({
      title: "Figure drawing",
      due: "2026-11-18T19:00",
      recurrence: "FREQ=WEEKLY",
    });
    const vault = createMemoryVault({ "Dock/Figure drawing.md": quest });
    const uri = `${MEMORY_ROOT}/Dock/Figure drawing.md`;
    const readQuest = () =>
      taskFromText(
        { id: uri, uri, fileName: "Figure drawing.md", name: "Figure drawing" },
        vault.hooks.read("Dock/Figure drawing.md") ?? "",
      ) as ReadTask;
    const at = new Date(2026, 10, 25, 19, 0);

    const first = await completeTask(vault, readQuest(), {
      spawn: true,
      taken: new Set(),
      at,
    });
    vault.hooks.write("Dock/Figure drawing.md", quest);
    vi.setSystemTime(new Date(2026, 10, 26, 9, 0));

    const second = await completeTask(vault, readQuest(), {
      spawn: true,
      taken: new Set(),
      at,
    });

    expect(first.successor?.fileName).toBe("Figure drawing 2026-12-02.md");
    expect(second.successor?.fileName).toBe("Figure drawing 2026-12-02.md");
    expect(Object.keys(vault.hooks.files()).sort()).toEqual([
      "Dock/Figure drawing 2026-12-02.md",
      "Dock/Figure drawing.md",
    ]);
  });
});
