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
import { fingerprint } from "@/utils/fingerprint";
import { healTornNotes } from "../planned-writes";
import { displayName, parentUri, safAdapter } from "./saf";

// Real SAF uris: the folder path is percent-encoded in the final
// segment, so a plain split("/") yields "primary%3A..." and a plain
// decode yields "Tasks/Lists". The display name is the last part.
const treeUri =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault";
const OLD_URI =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks%2FCall.md";
const FOLDER_URI =
  "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks";

beforeEach(() => {
  saf.reset();
});

describe("displayName", () => {
  it("names a tree document uri after its deepest folder", () => {
    expect(
      displayName(
        `${treeUri}/document/primary%3ADocuments%2Fvault%2FTasks%2FLists`,
      ),
    ).toBe("Lists");
  });

  it("names a nested file uri after the file", () => {
    expect(
      displayName(
        `${treeUri}/document/primary%3ADocuments%2Fvault%2FTasks%2FLists%2FErrands.md`,
      ),
    ).toBe("Errands.md");
  });
});

describe("parentUri", () => {
  it("cuts the last segment of an external storage document uri", () => {
    expect(parentUri(OLD_URI)).toBe(FOLDER_URI);
  });

  it("keeps the encoded document id intact when the name has a space", () => {
    expect(
      parentUri(
        "content://com.android.externalstorage.documents/tree/primary%3ADocuments%2Fvault/document/primary%3ADocuments%2Fvault%2FTasks%2FCall%20Mum.md",
      ),
    ).toBe(FOLDER_URI);
  });

  it("cuts the last segment of a downloads document uri", () => {
    expect(
      parentUri(
        "content://com.android.providers.downloads.documents/tree/downloads/document/downloads%2Fvault%2FTasks%2FCall.md",
      ),
    ).toBe(
      "content://com.android.providers.downloads.documents/tree/downloads/document/downloads%2Fvault%2FTasks",
    );
  });

  it("reads lowercase escapes in the tree id", () => {
    expect(
      parentUri(
        "content://com.android.externalstorage.documents/tree/primary%3aDocuments%2fvault/document/primary%3ADocuments%2Fvault%2FTasks%2FCall.md",
      ),
    ).toBe(FOLDER_URI);
  });

  it("keeps a raw plus in the document id as a plus", () => {
    expect(
      parentUri(
        `${treeUri}/document/primary%3ADocuments%2Fvault%2FC++%2FCall.md`,
      ),
    ).toBe(`${treeUri}/document/primary%3ADocuments%2Fvault%2FC%2B%2B`);
  });

  it("cuts a raw slashed document id under a folder named document", () => {
    expect(
      parentUri(`${treeUri}/document/primary:Documents/vault/document/Call.md`),
    ).toBe(`${treeUri}/document/primary%3ADocuments%2Fvault%2Fdocument`);
  });

  it("throws on a malformed escape in the document id", () => {
    expect(() =>
      parentUri(`${treeUri}/document/primary%3ADocuments%2Fvault%2F100%.md`),
    ).toThrow(URIError);
  });

  it("has no parent for a bare file name", () => {
    expect(parentUri("Call.md")).toBe("");
  });
});

describe("safAdapter", () => {
  it("has no root before a grant, and none when the picker is cancelled", async () => {
    expect(await safAdapter.savedRoot()).toBeNull();

    saf.setGrant(false);

    expect(await safAdapter.requestRoot()).toBeNull();
    expect(await safAdapter.savedRoot()).toBeNull();
  });

  it("takes the empty file away when the create cannot write it", async () => {
    saf.put("Tasks/Call.md", "call");
    saf.failNextWrite();

    await expect(
      safAdapter.create(saf.uriOf("Tasks"), "Milk.md", "milk"),
    ).rejects.toThrow("disk full");

    expect(saf.paths()).toEqual(["Tasks/", "Tasks/Call.md"]);
  });
});

describe("a note write that a kill cuts short", () => {
  const PATH = "Journal/2026-12-24.md";
  const BEFORE = "- 09:00 coffee\n";
  const PLANNED = "- 09:00 coffee\n- 09:30 call the bank\n";

  function plannedFiles(): string[] {
    return [...saf.appStorage.files.keys()].filter((uri) =>
      uri.includes("planned-write"),
    );
  }

  it("is whole again after the next start when the kill lands before the bytes", async () => {
    saf.put(PATH, BEFORE);
    saf.killNextWrite();

    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    expect(saf.text(PATH)).toBe("");

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(PLANNED);
  });

  it("is whole again after the next start when the kill lands part way through the bytes", async () => {
    saf.put(PATH, BEFORE);
    saf.killNextWrite(20);

    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    expect(saf.text(PATH)).toBe(PLANNED.slice(0, 20));

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(PLANNED);
  });

  it("is whole again after the next start when the kill cuts a character in two", async () => {
    const planned = "- 09:00 café ☕ call\n";
    saf.put(PATH, BEFORE);
    saf.killNextWrite(12);

    await expect(safAdapter.write(saf.uriOf(PATH), planned)).rejects.toThrow(
      "killed",
    );
    expect(saf.text(PATH)).toBe("- 09:00 caf\uFFFD");

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(planned);
  });

  it("leaves the note alone when the kill lands while the plan moves into place", async () => {
    saf.put(PATH, BEFORE);
    saf.appStorage.killDuringMove();

    await expect(
      safAdapter.write(saf.uriOf(PATH), PLANNED),
    ).rejects.toThrow("killed");
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(BEFORE);
    expect(plannedFiles()).toEqual([]);
  });

  it("forgets the plan of a note deleted after the kill", async () => {
    saf.put(PATH, BEFORE);
    saf.killNextWrite();
    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    await saf.module.deleteAsync(saf.uriOf(PATH));

    await healTornNotes(safAdapter);
    saf.put(PATH, "");
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe("");
  });

  it("keeps a change another app made after the kill", async () => {
    saf.put(PATH, BEFORE);
    saf.killNextWrite();
    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    saf.put(PATH, "- 10:00 written on the desktop\n");

    await healTornNotes(safAdapter);
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe("- 10:00 written on the desktop\n");
  });

  it("keeps a change another app makes between the heal's read and its write", async () => {
    const desktop = "- 10:00 written on the desktop\n";
    saf.put(PATH, BEFORE);
    saf.killNextWrite(20);
    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    saf.editAfterNextRead(PATH, desktop);

    await healTornNotes(safAdapter);
    expect(saf.text(PATH)).toBe(desktop);
    expect(plannedFiles()).toHaveLength(1);
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(desktop);
    expect(plannedFiles()).toEqual([]);
  });

  it("heals at a later start when the plan will not read at the first", async () => {
    saf.put(PATH, BEFORE);
    saf.killNextWrite();
    await expect(safAdapter.write(saf.uriOf(PATH), PLANNED)).rejects.toThrow(
      "killed",
    );
    saf.appStorage.failNextRead();

    await healTornNotes(safAdapter);
    expect(saf.text(PATH)).toBe("");
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(PLANNED);
  });

  it("forgets a plan that is not JSON", async () => {
    saf.appStorage.files.set(
      `${saf.appStorage.document.uri}/monkey-tasks-planned-write-cut.json`,
      '{"uri": "content://',
    );

    await healTornNotes(safAdapter);

    expect(plannedFiles()).toEqual([]);
  });

  it.each([
    ["lowercase", PATH],
    ["raw slashes", PATH],
    ["lowercase tree", PATH],
    ["raw plus", "Journal/C++ notes.md"],
    ["raw slashes", "document/2026-12-24.md"],
  ] as const)(
    "heals a note the folder lists with %s in its uri, at %s",
    async (spelling, path) => {
      saf.put(path, BEFORE);
      saf.killNextWrite();
      await expect(safAdapter.write(saf.uriOf(path), PLANNED)).rejects.toThrow(
        "killed",
      );
      saf.spellListedUris(spelling);
      saf.failNextRead();

      await healTornNotes(safAdapter);
      expect(saf.text(path)).toBe("");
      await healTornNotes(safAdapter);

      expect(saf.text(path)).toBe(PLANNED);
    },
  );

  it.each(["lowercase", "raw slashes"] as const)(
    "heals a note planned under a uri with %s that the folder lists plainly",
    async (spelling) => {
      saf.put(PATH, BEFORE);
      saf.killNextWrite();
      await expect(
        safAdapter.write(saf.spelledUriOf(PATH, spelling), PLANNED),
      ).rejects.toThrow("killed");
      saf.failNextRead();

      await healTornNotes(safAdapter);
      expect(saf.text(PATH)).toBe("");
      await healTornNotes(safAdapter);

      expect(saf.text(PATH)).toBe(PLANNED);
    },
  );

  function keepPlanUnderSpelledKey(uri: string, text: string): void {
    new saf.appStorage.File(
      saf.appStorage.document,
      `monkey-tasks-planned-write-${fingerprint(uri)}.json`,
    ).writeSync(JSON.stringify({ uri, text }));
  }

  it("keeps a removed line removed when a failed save used another spelling", async () => {
    saf.put(PATH, PLANNED);
    saf.failNextWrite();
    await expect(
      safAdapter.write(
        saf.spelledUriOf(PATH, "lowercase"),
        `${PLANNED}- 10:00 walk\n`,
      ),
    ).rejects.toThrow("disk full");

    await safAdapter.write(saf.uriOf(PATH), BEFORE);
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(BEFORE);
    expect(plannedFiles()).toEqual([]);
  });

  it("finishes the newer save when a failed one used another spelling", async () => {
    const newer = "- 09:00 coffee\n- 11:00 post the parcel\n";
    saf.put(PATH, BEFORE);
    saf.failNextWrite();
    await expect(
      safAdapter.write(saf.spelledUriOf(PATH, "lowercase"), PLANNED),
    ).rejects.toThrow("disk full");
    saf.killNextWrite(BEFORE.length);
    await expect(safAdapter.write(saf.uriOf(PATH), newer)).rejects.toThrow(
      "killed",
    );

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(newer);
  });

  it("heals a plan left under the key of its spelled uri, then forgets it", async () => {
    saf.put(PATH, "");
    keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, "lowercase"), PLANNED);

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(PLANNED);
    expect(plannedFiles()).toEqual([]);
  });

  it("forgets a whole note's plan left under the key of its spelled uri", async () => {
    saf.put(PATH, "- 10:00 written on the desktop\n");
    keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, "lowercase"), PLANNED);

    await healTornNotes(safAdapter);

    expect(plannedFiles()).toEqual([]);
  });

  it("prefers the newer plan over one left under a spelled key", async () => {
    const newer = "- 09:00 coffee\n- 11:00 post the parcel\n";
    saf.put(PATH, BEFORE);
    keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, "lowercase"), PLANNED);
    saf.killNextWrite(BEFORE.length);
    await expect(safAdapter.write(saf.uriOf(PATH), newer)).rejects.toThrow(
      "killed",
    );

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(newer);
    expect(plannedFiles()).toEqual([]);
  });

  it.each([
    ["spelled", "plain"],
    ["plain", "spelled"],
  ] as const)(
    "finishes the newest of two old plans, %s key then %s key",
    async (...order) => {
      const newer = "- 09:00 coffee\n- 11:00 post the parcel\n";
      const uris = {
        plain: saf.uriOf(PATH),
        spelled: saf.spelledUriOf(PATH, "lowercase"),
      };
      saf.put(PATH, "");
      keepPlanUnderSpelledKey(uris[order[0]], PLANNED);
      keepPlanUnderSpelledKey(uris[order[1]], newer);

      await healTornNotes(safAdapter);

      expect(saf.text(PATH)).toBe(newer);
      expect(plannedFiles()).toEqual([]);
    },
  );

  describe("two old plans written in one clock tick", () => {
    const OLDER = `${BEFORE}- 10:00 walk\n`;
    const NEWER = `${OLDER}- 11:00 post the parcel\n`;
    const DIVERGED = `${BEFORE}- 11:00 post the parcel\n`;

    function twoPlans(
      first: ["plain" | "lowercase" | "raw slashes", string],
      second: ["plain" | "lowercase" | "raw slashes", string],
    ): void {
      saf.appStorage.holdClock();
      for (const [spelling, text] of [first, second]) {
        keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, spelling), text);
      }
    }

    it.each([
      ["plain", "lowercase"],
      ["lowercase", "plain"],
      ["lowercase", "raw slashes"],
    ] as const)(
      "finishes the longer plan, older under %s and newer under %s",
      async (older, newer) => {
        twoPlans([older, OLDER], [newer, NEWER]);
        saf.put(PATH, NEWER.slice(0, BEFORE.length + 6));

        await healTornNotes(safAdapter);

        expect(saf.text(PATH)).toBe(NEWER);
        expect(plannedFiles()).toEqual([]);
      },
    );

    it.each([
      ["plain", "lowercase"],
      ["lowercase", "plain"],
    ] as const)(
      "finishes the plan the note is a torn copy of, under %s not %s",
      async (torn, other) => {
        twoPlans([torn, OLDER], [other, DIVERGED]);
        saf.put(PATH, OLDER.slice(0, BEFORE.length + 4));

        await healTornNotes(safAdapter);

        expect(saf.text(PATH)).toBe(OLDER);
        expect(plannedFiles()).toEqual([]);
      },
    );

    it("keeps the longer plan when a kill cuts the heal's write", async () => {
      twoPlans(["lowercase", OLDER], ["plain", NEWER]);
      saf.put(PATH, BEFORE);
      saf.killNextWrite();

      await healTornNotes(safAdapter);
      await healTornNotes(safAdapter);

      expect(saf.text(PATH)).toBe(NEWER);
    });
  });

  it.each(["killBeforeMove", "killDuringMove"] as const)(
    "never applies the older plan after %s on the newer one",
    async (kill) => {
      const newer = `${PLANNED}- 11:00 post the parcel\n`;
      const torn = newer.slice(0, BEFORE.length + 6);
      saf.put(PATH, torn);
      keepPlanUnderSpelledKey(saf.uriOf(PATH), PLANNED);
      keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, "lowercase"), newer);
      saf.appStorage[kill]();

      await healTornNotes(safAdapter);
      expect(saf.text(PATH)).toBe(torn);
      await healTornNotes(safAdapter);

      expect(saf.text(PATH)).toBe(newer);
      expect(plannedFiles()).toEqual([]);
    },
  );

  it.each(["failNextRead", "killDuringMove"] as const)(
    "drops an old plan on a save under its own spelling after %s at start",
    async (failure) => {
      const spelled = saf.spelledUriOf(PATH, "lowercase");
      keepPlanUnderSpelledKey(spelled, PLANNED);
      saf.put(PATH, PLANNED.slice(0, BEFORE.length + 3));
      if (failure === "failNextRead") {
        saf.appStorage.failNextRead();
      } else {
        saf.appStorage.killDuringMove();
      }
      await healTornNotes(safAdapter);

      await safAdapter.write(spelled, BEFORE);
      await healTornNotes(safAdapter);

      expect(saf.text(PATH)).toBe(BEFORE);
      expect(plannedFiles()).toEqual([]);
    },
  );

  it("forgets two tied plans of a deleted note", async () => {
    saf.appStorage.holdClock();
    keepPlanUnderSpelledKey(saf.uriOf(PATH), PLANNED);
    keepPlanUnderSpelledKey(saf.spelledUriOf(PATH, "lowercase"), BEFORE);
    saf.put("Journal/other.md", "");

    await healTornNotes(safAdapter);

    expect(plannedFiles()).toEqual([]);
  });

  it("drops an old plan on the next save after a heal that could not read", async () => {
    const spelled = saf.spelledUriOf(PATH, "lowercase");
    saf.put(PATH, "");
    keepPlanUnderSpelledKey(spelled, PLANNED);
    saf.failNextRead();
    await healTornNotes(safAdapter);

    await safAdapter.write(spelled, BEFORE);
    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe(BEFORE);
  });

  it("leaves a whole note alone at the next start", async () => {
    saf.put(PATH, BEFORE);
    await safAdapter.write(saf.uriOf(PATH), PLANNED);
    saf.put(PATH, "");

    await healTornNotes(safAdapter);

    expect(saf.text(PATH)).toBe("");
  });

  it("never truncates the note when the planned text cannot be kept", async () => {
    saf.put(PATH, BEFORE);
    saf.appStorage.failWrites();

    await expect(
      safAdapter.write(saf.uriOf(PATH), PLANNED),
    ).rejects.toThrow();

    expect(saf.text(PATH)).toBe(BEFORE);
  });
});
