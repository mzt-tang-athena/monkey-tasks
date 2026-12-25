import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system/legacy", async () => {
  const { sharedSimSaf } = await import("./sim-saf");
  return sharedSimSaf.legacy;
});
vi.mock("expo-file-system", async () => {
  const { sharedSimSaf } = await import("./sim-saf");
  return sharedSimSaf.files;
});

import { editNote } from "@/lib/journal/daily-note";
import { resetLane } from "@/lib/vault/lane";
import { safAdapter } from "@/lib/vault/adapters/saf";
import { addressIn } from "@/testing/block-address";
import { createSimSaf, sharedSimSaf } from "./sim-saf";
import { DAY } from "./surfaces";
import {
  createSimulator,
  describeRun,
  type SimConfig,
  type SimResult,
} from "./simulation";

const { simulate, findSeed } = createSimulator(safAdapter);

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const SEEDS_PER_SWEEP = 300;
const SWEEP = Array.from({ length: SEEDS_PER_SWEEP }, (_, index) => index + 1);

const aloneWithTheApp: Omit<SimConfig, "seed"> = {
  livesync: false,
  desktopLines: [],
};

async function sweep(
  config: Omit<SimConfig, "seed">,
): Promise<SimResult[]> {
  const results: SimResult[] = [];
  for (const seed of SWEEP) {
    results.push(await simulate({ ...config, seed }));
  }
  return results;
}

function violations(results: SimResult[]): string[] {
  return results
    .filter((result) => result.violation != null)
    .map(describeRun);
}

async function firstViolation(
  config: Omit<SimConfig, "seed">,
  invariant: string,
): Promise<SimResult> {
  const found = await findSeed(
    config,
    SWEEP,
    (result) => result.violation?.invariant === invariant,
  );
  if (found == null) {
    throw new Error(`no seed under ${SEEDS_PER_SWEEP} breaks ${invariant}`);
  }
  return found;
}

function inOrder(trace: string[], names: string[]): boolean {
  let from = 0;
  for (const name of names) {
    const at = trace.indexOf(name, from);
    if (at === -1) {
      return false;
    }
    from = at + 1;
  }
  return true;
}

describe("a failing seed replays", () => {
  it("runs the same steps again, and again from its own trace", async () => {
    const config = { ...aloneWithTheApp, seed: 2 };
    const first = await simulate(config);
    const second = await simulate(config);
    const replayed = await simulate({ ...config, seed: 0 }, first.trace);

    expect(first.violation).not.toBeNull();
    expect(second).toEqual(first);
    expect({ ...replayed, seed: first.seed }).toEqual(first);
  });

  it("takes another road on another seed", async () => {
    const a = await simulate({ ...aloneWithTheApp, seed: 2 });
    const b = await simulate({ ...aloneWithTheApp, seed: 3 });

    expect(b.trace).not.toEqual(a.trace);
  });

  it("names a step that is not enabled, so a stale trace says so", async () => {
    await expect(
      simulate({ ...aloneWithTheApp, seed: 0 }, ["SafWritesTheBytes"]),
    ).rejects.toThrow(/step 1 "SafWritesTheBytes" is not enabled/);
  });
});

describe("the compare-and-write gap in writeNoteIfUnchanged", () => {
  it("loses an Obsidian line from the Journal on seed 2", async () => {
    const found = await findSeed(aloneWithTheApp, SWEEP);

    expect(found?.seed).toBe(2);
    expect(found?.violation).toMatchObject({
      invariant: "NoAcknowledgedLineLost",
      detail: "obsidian-1",
    });
    expect(
      inOrder(found!.trace, [
        "TheLaneChecksTheNote",
        "YouEditInObsidian(obsidian-1)",
        "SafTruncatesTheNote",
        "SafWritesTheBytes",
      ]),
    ).toBe(true);
    expect(found!.text).not.toContain("obsidian-1");
  });

  it("replays the model's trace step by step", async () => {
    const trace = [
      "AppOpensThePage",
      "AppListsTheFolder",
      "AppListsTheFolder",
      "AppListsTheFolder",
      "AppReadsThePage",
      "YouTypeALine(app-1)",
      "TheLaneFindsTheNote",
      "TheLaneFindsTheNote",
      "TheLaneFindsTheNote",
      "TheLaneChecksTheNote",
      "TheLaneChecksTheNote",
      "YouEditInObsidian(obsidian-1)",
      "SafTruncatesTheNote",
      "SafWritesTheBytes",
    ];

    const result = await simulate(
      { ...aloneWithTheApp, seed: 0, appLines: ["app-1"], obsidianLines: ["obsidian-1"] },
      trace,
    );

    expect(result.trace).toEqual(trace);
    expect(result.violation).toMatchObject({
      invariant: "NoAcknowledgedLineLost",
      detail: "obsidian-1",
    });
    expect(result.text).toContain("- app-1");
    expect(result.text).not.toContain("obsidian-1");
  });

  it("loses an Obsidian line from an Inbox note the same way", async () => {
    const found = await firstViolation(
      { ...aloneWithTheApp, surface: "inbox" },
      "NoAcknowledgedLineLost",
    );

    expect(found.violation?.detail).toMatch(/^obsidian-/);
    expect(
      inOrder(found.trace, [
        "TheLaneChecksTheNote",
        "SafTruncatesTheNote",
        "SafWritesTheBytes",
      ]),
    ).toBe(true);
  });

  it("brings a line deleted in Obsidian back from the app's older text", async () => {
    const found = await firstViolation(
      { ...aloneWithTheApp, obsidianDeletes: true },
      "NoDeletedLineBack",
    );
    const deleteAt = found.trace.findIndex((step) =>
      step.startsWith("YouDeleteInObsidian"),
    );

    expect(deleteAt).toBeGreaterThan(-1);
    expect(found.trace.slice(deleteAt)).toContain("SafWritesTheBytes");
  });
});

describe("a kill mid-write", () => {
  it("leaves a torn Journal note after the truncate", async () => {
    const found = await firstViolation(
      { ...aloneWithTheApp, obsidianLines: [], maxKills: 1 },
      "NoAcknowledgedLineLost",
    );

    expect(found.trace.slice(-2)).toEqual([
      "SafTruncatesTheNote",
      "TheAppIsKilled",
    ]);
    expect(found.text).toBe("");
  });

  it("leaves a torn Inbox note after the truncate", async () => {
    const found = await findSeed(
      { ...aloneWithTheApp, surface: "inbox", obsidianLines: [], maxKills: 1 },
      SWEEP,
    );

    expect(found?.trace.slice(-2)).toEqual([
      "SafTruncatesTheNote",
      "TheAppIsKilled",
    ]);
    expect(found?.text).toBe("");
  });

  it("leaves an empty note when a create dies, and the next save lands on it", async () => {
    const trace = [
      "AppOpensThePage",
      "AppListsTheFolder",
      "AppListsTheFolder",
      "AppListsTheFolder",
      "YouTypeALine(app-1)",
      "TheLaneFindsTheNote",
      "TheLaneFindsTheNote",
      "TheLaneFindsTheNote",
      "SafCreatesTheNote",
      "TheAppIsKilled",
    ];

    const result = await simulate(
      {
        ...aloneWithTheApp,
        seed: 0,
        noteExists: false,
        obsidianLines: [],
        maxKills: 1,
      },
      trace,
    );

    expect(result.violation).toBeNull();
    expect(result.trace.slice(0, trace.length)).toEqual(trace);
    expect(result.files).toContain("Journal/Daily/2026-12-24.md");
    expect(result.text).toContain("- app-2");
    expect(result.text).not.toContain("app-1");
    expect(
      result.files.filter((path) => path.endsWith(".md")),
    ).toHaveLength(1);
  });
});

describe("a LiveSync replay", () => {
  it("overwrites the app's saved line with the whole file it staged", async () => {
    const found = await firstViolation(
      {
        atomicWriters: ["app"],
        appLines: ["app-1"],
        obsidianLines: [],
        desktopLines: ["desktop-1"],
      },
      "NoAcknowledgedLineLost",
    );

    expect(found.violation?.detail).toBe("app-1");
    expect(
      inOrder(found.trace, [
        "LiveSyncChecksAnIncomingVersion",
        "YouTypeALine(app-1)",
        "LiveSyncWritesTheFile",
      ]),
    ).toBe(true);
  });
});

describe("with nothing to interleave, every invariant holds", () => {
  it("keeps every line when the app alone writes, on every seed", async () => {
    for (const surface of ["journal", "inbox"] as const) {
      const results = await sweep({
        ...aloneWithTheApp,
        surface,
        obsidianLines: [],
      });

      expect(violations(results)).toEqual([]);
      expect(results.every((result) => result.text?.includes("app-2"))).toBe(
        true,
      );
    }
  });

  it("keeps every line when every writer is atomic", async () => {
    for (const surface of ["journal", "inbox"] as const) {
      const results = await sweep({
        surface,
        atomicWriters: ["app", "livesync"],
        obsidianDeletes: true,
      });

      expect(violations(results)).toEqual([]);
    }
  });

  it("makes one daily note when Obsidian and the app both create it", async () => {
    const results = await sweep({
      noteExists: false,
      atomicWriters: ["app", "livesync"],
    });

    expect(violations(results)).toEqual([]);
    for (const result of results) {
      expect(
        result.files.filter((path) => path.endsWith(".md")),
      ).toEqual(["Journal/Daily/2026-12-24.md"]);
    }
  });

  it("keeps the lines of a CRLF note with unicode text", async () => {
    const text =
      "---\r\ntags: [daily]\r\n---\r\n# Today\r\n9:00\r\n- Ate: [[oatmeal]] #food\r\n- caf\u00e9 \u65e5\u8a18 \ud83c\udf5c\r\n";

    const results = await sweep({
      initial: { text },
      atomicWriters: ["app", "livesync"],
    });

    expect(violations(results)).toEqual([]);
    expect(results.every((result) => result.text?.includes("- app-2"))).toBe(true);
  });

  it("leaves one note when a create races Obsidian's, on every seed", async () => {
    const results = await sweep({ noteExists: false, ...aloneWithTheApp });

    expect(violations(results).filter((text) => text.includes("NoDuplicateNote"))).toEqual([]);
  });
});

describe("app work that waits a turn of the event loop", () => {
  const note = `Journal/Daily/${DAY}.md`;

  it("loses an Obsidian line when a write lands again a turn later, on every seed", async () => {
    let run = 0;
    const late = createSimulator({
      ...safAdapter,
      async write(uri: string, text: string) {
        await safAdapter.write(uri, text);
        const mine = run;
        setImmediate(() => {
          if (mine === run) {
            sharedSimSaf.saf.put(note, text);
          }
        });
      },
    });
    const results: SimResult[] = [];
    for (const seed of SWEEP) {
      run += 1;
      results.push(
        await late.simulate({ ...aloneWithTheApp, atomicWriters: ["app"], seed }),
      );
    }
    run += 1;

    expect(
      results.filter(
        (result) => result.violation?.invariant === "NoAcknowledgedLineLost",
      ),
    ).toHaveLength(SEEDS_PER_SWEEP);
  });

  it.each([
    ["a turn", 1],
    ["two turns", 2],
  ])(
    "runs app work %s late before the next outside step",
    async (_label, turns) => {
      const events: string[] = [];
      let first = true;
      const delayed = createSimulator({
        ...safAdapter,
        async list(uri: string) {
          if (first) {
            first = false;
            void (async () => {
              for (let turn = 0; turn < turns; turn += 1) {
                await new Promise<void>((resolve) => setImmediate(resolve));
              }
              events.push("late app work");
            })();
          }
          return safAdapter.list(uri);
        },
      });
      const put = sharedSimSaf.saf.put;
      vi.spyOn(sharedSimSaf.saf, "put").mockImplementation((path, text) => {
        events.push("vault put");
        put(path, text);
      });

      await delayed.simulate(
        { ...aloneWithTheApp, seed: 1 },
        [
          "AppOpensThePage",
          "AppListsTheFolder",
          "AppListsTheFolder",
          "AppListsTheFolder",
          "AppReadsThePage",
          "YouTypeALine(app-1)",
          "YouEditInObsidian(obsidian-1)",
        ],
      );

      expect(events.slice(0, 3)).toEqual([
        "vault put",
        "late app work",
        "vault put",
      ]);
    },
  );
});

describe("an app that waits on something outside the sim", () => {
  it("fails the run instead of hanging", async () => {
    const stuck = createSimulator({
      ...safAdapter,
      findFolder: () => new Promise<string | null>(() => undefined),
    });

    await expect(
      stuck.simulate({ ...aloneWithTheApp, obsidianLines: [], seed: 1 }),
    ).rejects.toThrow("the app neither reached a gate nor finished");
  });
});

describe("a write shorter than the file", () => {
  const longer = "# Today\n9:00\n- first\n- second\n- third\n- fourth\n";

  async function shrinkTheNote(): Promise<string | null> {
    sharedSimSaf.reset();
    resetLane();
    const root = await safAdapter.requestRoot();
    sharedSimSaf.saf.put(`Journal/Daily/${DAY}.md`, longer);
    const result = await editNote(safAdapter, root!, {
      day: DAY,
      base: longer,
      edit: { kind: "block", at: addressIn(longer, 0), lines: ["first"] },
    });
    expect(result.outcome).toBe("written");
    return sharedSimSaf.saf.text(`Journal/Daily/${DAY}.md`);
  }

  it("leaves no tail of the old note behind", async () => {
    const text = await shrinkTheNote();

    expect(text).toBe("# Today\n9:00\n- first\n");
  });
});

describe("a truncating open behaves like the provider's", () => {
  const path = "Tasks/Call.md";
  const bytes = new TextEncoder().encode("new");

  function opened() {
    const sim = createSimSaf();
    sim.saf.put(path, "a longer old text");
    const handle = sim.files.File(sim.saf.uriOf(path)).open("wt");
    return { sim, handle };
  }

  it("fails on a removed document and does not bring it back", async () => {
    const { sim, handle } = opened();
    await sim.legacy.deleteAsync(sim.saf.uriOf(path));

    await expect(handle.writeBytes(bytes)).rejects.toThrow(/no such file/);
    expect(sim.saf.paths()).toEqual(["Tasks/"]);
  });

  it("fails on a full disk and keeps the old text", async () => {
    const { sim, handle } = opened();
    sim.saf.failNextWrite();

    await expect(handle.writeBytes(bytes)).rejects.toThrow(/disk full/);
    expect(sim.saf.text(path)).toBe("a longer old text");
  });

  it("empties the document, then writes the bytes", async () => {
    const { sim, handle } = opened();
    await handle.writeBytes(bytes);

    expect(sim.saf.text(path)).toBe("new");
  });
});
