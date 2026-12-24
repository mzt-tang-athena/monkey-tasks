import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system/legacy", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.module;
});
vi.mock("expo-file-system", async () => {
  const { sharedFakeSaf } = await import("@/testing/fake-saf");
  return sharedFakeSaf.fileModule;
});

import { sharedFakeSaf as saf } from "@/testing/fake-saf";
import { createMemoryVault, MEMORY_ROOT } from "./adapters/memory";
import { outsideWriterBeforeMakeFolder } from "./adapters/outside-writer";
import { safAdapter } from "./adapters/saf";
import {
  FolderNameError,
  ensureFolder,
  folderNameProblem,
} from "./folders";
import { resetLane, runInLane } from "./lane";

beforeEach(() => {
  resetLane();
  saf.reset();
});

const providers: { name: string; key?: (name: string) => string }[] = [
  { name: "exact" },
  { name: "case-insensitive", key: (name) => name.toLowerCase() },
  { name: "normalising", key: (name) => name.normalize("NFC") },
  {
    name: "windows-like",
    key: (name) => name.normalize("NFC").toLowerCase().replace(/[. ]+$/, ""),
  },
];

const goodNames = ["Journal", "Inbox", "Café", "Tasks 2.0"];

function lookalikes(name: string): string[] {
  return [
    name,
    name.toLowerCase(),
    name.toUpperCase(),
    name.normalize("NFD"),
    `${name}.`,
    `${name} `,
  ];
}

const badNames = [
  "",
  " ",
  ".",
  "..",
  "a/b",
  "a\\b",
  "a:b",
  "a\u0000b",
  "Journal.",
  "Journal ",
  " Journal",
  "Cafe\u0301",
  "CON",
  "con",
  "Nul.txt",
  "COM1",
  "lpt9",
];

function folderNames(vault: ReturnType<typeof createMemoryVault>): string[] {
  return [...new Set(Object.keys(vault.hooks.files()).map((p) => p.split("/")[0]))];
}

describe("folderNameProblem", () => {
  it.each(goodNames)("accepts %j", (name) => {
    expect(folderNameProblem(name)).toBeNull();
  });

  it.each(badNames)("refuses %j", (name) => {
    expect(folderNameProblem(name)).not.toBeNull();
  });
});

describe("ensureFolder over every kind of provider", () => {
  const rows = providers.flatMap((provider) =>
    goodNames.flatMap((asked) =>
      [null, ...lookalikes(asked)].flatMap((outside) =>
        (["before", "during"] as const).map((when) => ({
          provider,
          asked,
          outside,
          when,
          label: `${provider.name}, asked ${JSON.stringify(asked)}, outside ${JSON.stringify(outside)}, ${when}`,
        })),
      ),
    ),
  );

  it.each(rows)("keeps one rule: $label", async (row) => {
    const { provider, asked, outside, when } = row;
    const seed =
      outside != null && when === "before"
        ? { [`${outside}/Keep.md`]: "keep" }
        : {};
    const vault = createMemoryVault(seed, { nameKey: provider.key });
    const subject =
      outside != null && when === "during"
        ? outsideWriterBeforeMakeFolder(vault, () =>
            vault.hooks.write(`${outside}/Keep.md`, "keep"),
          )
        : vault;

    const outcome = await runInLane("folder", subject, (writer) =>
      ensureFolder(writer, MEMORY_ROOT, asked),
    ).then(
      (uri) => ({ uri, error: null }),
      (error: unknown) => ({ uri: null, error }),
    );

    const names = (await vault.list(MEMORY_ROOT)).map((entry) => entry.name);
    for (const name of names) {
      expect([outside, asked]).toContain(name);
    }
    if (outside != null) {
      expect(vault.hooks.read(`${outside}/Keep.md`)).toBe("keep");
    }
    if (outcome.error == null) {
      expect(outcome.uri).toBe(`${MEMORY_ROOT}/${asked}`);
      expect(await vault.findFolder(MEMORY_ROOT, asked)).toBe(outcome.uri);
    } else {
      expect(outcome.error).toBeInstanceOf(FolderNameError);
      expect(names).toEqual(outside == null ? [] : [outside]);
    }
    if (outside === asked || outside == null) {
      expect(outcome.error).toBeNull();
    }
  });
});

describe("ensureFolder with a name no provider should be given", () => {
  it.each(badNames)("refuses %j before it asks the provider", async (name) => {
    const vault = createMemoryVault({ "Keep/Keep.md": "keep" });
    const makeFolder = vi.spyOn(vault, "makeFolder");

    await expect(
      runInLane("folder", vault, (writer) =>
        ensureFolder(writer, MEMORY_ROOT, name),
      ),
    ).rejects.toBeInstanceOf(FolderNameError);

    expect(makeFolder).not.toHaveBeenCalled();
    expect(vault.hooks.files()).toEqual({ "Keep/Keep.md": "keep" });
    expect(folderNames(vault)).toEqual(["Keep"]);
  });
});

describe("ensureFolder when the renamed folder is not empty", () => {
  it("leaves the folder and refuses", async () => {
    const vault = createMemoryVault({});
    const subject = {
      ...vault,
      async makeFolder(parentUri: string, name: string) {
        vault.hooks.write("Journal/Keep.md", "keep");
        const made = await vault.makeFolder(parentUri, name);
        vault.hooks.write(`${made.name}/theirs.md`, "theirs");
        return made;
      },
    };

    await expect(
      runInLane("folder", subject, (writer) =>
        ensureFolder(writer, MEMORY_ROOT, "Journal"),
      ),
    ).rejects.toBeInstanceOf(FolderNameError);

    expect(vault.hooks.files()).toEqual({
      "Journal/Keep.md": "keep",
      "Journal (1)/theirs.md": "theirs",
    });
  });
});

describe("ensureFolder when the provider returns a name that is not ours", () => {
  it("removes nothing and refuses", async () => {
    const vault = createMemoryVault({});
    await vault.makeFolder(MEMORY_ROOT, "Other");
    const subject = {
      ...vault,
      async makeFolder() {
        return { uri: `${MEMORY_ROOT}/Other`, name: "Other" };
      },
    };

    await expect(
      runInLane("folder", subject, (writer) =>
        ensureFolder(writer, MEMORY_ROOT, "Journal"),
      ),
    ).rejects.toBeInstanceOf(FolderNameError);

    expect(await vault.findFolder(MEMORY_ROOT, "Other")).toBe(
      `${MEMORY_ROOT}/Other`,
    );
  });
});

describe("ensureFolder on the SAF adapter over the fake provider", () => {
  it("reuses a folder that exists", async () => {
    saf.put("Journal/Keep.md", "keep");
    const root = (await safAdapter.requestRoot()) as string;
    const found = await safAdapter.findFolder(root, "Journal");

    const uri = await runInLane("folder", safAdapter, (writer) =>
      ensureFolder(writer, root, "Journal"),
    );

    expect(uri).toBe(found);
    expect(saf.paths()).toEqual(["Journal/", "Journal/Keep.md"]);
  });

  it("uses the folder an outside writer made first and drops its own", async () => {
    const root = (await safAdapter.requestRoot()) as string;
    const racing = outsideWriterBeforeMakeFolder(safAdapter, () =>
      saf.put("Journal/Keep.md", "keep"),
    );

    const uri = await runInLane("folder", racing, (writer) =>
      ensureFolder(writer, root, "Journal"),
    );

    expect(uri).toBe(await safAdapter.findFolder(root, "Journal"));
    expect(saf.paths()).toEqual(["Journal/", "Journal/Keep.md"]);
  });
});
