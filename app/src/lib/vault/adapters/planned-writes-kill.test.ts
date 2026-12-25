import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { healTornNotes } from "@/lib/vault/planned-writes";
import { safAdapter } from "./saf";

type Spelling = "plain" | "lowercase" | "raw slashes";
const PATH = "Journal/2026-12-24.md";
const BEFORE = "- 09:00 coffee\n";
const OLDER = `${BEFORE}- 10:00 walk\n`;
const NEWER = `${OLDER}- 11:00 post the parcel\n`;
const DIVERGED_LONG = `${BEFORE}- 11:00 post the parcel and buy stamps\n`;

let ops = 0;
let killAt = Number.POSITIVE_INFINITY;
let mode: "before" | "during" = "before";
let dead = false;
let trace: string[] = [];

function step(label: string): "go" | "kill-during" {
  if (dead) {
    throw new Error(`dead: ${label}`);
  }
  ops += 1;
  trace.push(label);
  if (ops === killAt) {
    dead = true;
    if (mode === "before") {
      throw new Error(`killed before ${label}`);
    }
    return "kill-during";
  }
  return "go";
}

type Method = (...args: unknown[]) => unknown;
const proto = saf.appStorage.File.prototype as unknown as Record<string, Method>;
const original = {
  writeSync: proto.writeSync,
  moveSync: proto.moveSync,
  delete: proto.delete,
  textSync: proto.textSync,
  read: saf.module.readAsStringAsync,
  File: saf.fileModule.File,
};

beforeEach(() => {
  saf.reset();
  ops = 0;
  killAt = Number.POSITIVE_INFINITY;
  dead = false;
  trace = [];
  proto.writeSync = function (this: { name: string }, ...args: unknown[]) {
    const verdict = step(`app write ${this.name.slice(-16)}`);
    if (verdict === "kill-during") {
      saf.appStorage.tearNextWrite();
    }
    return original.writeSync.apply(this, args);
  };
  proto.moveSync = function (this: { name: string }, ...args: unknown[]) {
    const verdict = step(`app move ${this.name.slice(-16)}`);
    if (verdict === "kill-during") {
      saf.appStorage.killDuringMove();
    }
    return original.moveSync.apply(this, args);
  };
  proto.delete = function (this: { name: string }, ...args: unknown[]) {
    step(`app delete ${this.name.slice(-16)}`);
    return original.delete.apply(this, args);
  };
  proto.textSync = function (this: { name: string }, ...args: unknown[]) {
    step(`app read ${this.name.slice(-16)}`);
    return original.textSync.apply(this, args);
  };
  saf.module.readAsStringAsync = async (uri: string) => {
    if (!uri.startsWith("file://")) {
      step("note read");
    }
    return original.read(uri);
  };
  type Handle = { writeBytes(b: Uint8Array): Promise<void>; close(): void };
  const wrapped = function (...parts: (string | { uri: string })[]) {
    const Made = original.File as unknown as new (
      ...p: unknown[]
    ) => Record<string, unknown>;
    const made = new Made(...parts);
    if (typeof parts[0] === "string" && parts[0].startsWith("content://")) {
      const open = made.open as (m: string) => Handle;
      made.open = (m: string): Handle => {
        const handle = open(m);
        return {
          async writeBytes(bytes: Uint8Array) {
            const verdict = step("note write");
            if (verdict === "kill-during") {
              saf.killNextWrite(Math.floor(bytes.length / 2));
            }
            return handle.writeBytes(bytes);
          },
          close: handle.close,
        };
      };
    }
    return made;
  };
  wrapped.prototype = original.File.prototype;
  (saf.fileModule as { File: unknown }).File = wrapped;
});

afterEach(() => {
  Object.assign(proto, {
    writeSync: original.writeSync,
    moveSync: original.moveSync,
    delete: original.delete,
    textSync: original.textSync,
  });
  saf.module.readAsStringAsync = original.read;
  (saf.fileModule as { File: unknown }).File = original.File;
});

function planFiles(): string[] {
  return [...saf.appStorage.files.keys()].filter((uri) =>
    uri.includes("planned-write"),
  );
}

function plant(plans: [Spelling, string][], note: string, held: boolean): void {
  saf.put(PATH, note);
  saf.appStorage.holdClock();
  for (const [spelling, text] of plans) {
    const uri = saf.spelledUriOf(PATH, spelling);
    new saf.appStorage.File(
      saf.appStorage.document,
      `monkey-tasks-planned-write-${fingerprint(uri)}.json`,
    ).writeSync(JSON.stringify({ uri, text }));
  }
  if (!held) {
    saf.appStorage.releaseClock();
  }
}

async function start(): Promise<void> {
  try {
    await healTornNotes(safAdapter);
  } catch {
    dead = true;
  }
}

type Scenario = { name: string; plans: [Spelling, string][]; note: string };

const torn = (text: string, keep: number) =>
  text.slice(0, BEFORE.length + keep);

const scenarios: Scenario[] = [
  {
    name: "one plan, spelled key",
    plans: [["lowercase", NEWER]],
    note: torn(NEWER, 4),
  },
  {
    name: "append tie, shorter at canonical, longer spelled",
    plans: [["plain", OLDER], ["lowercase", NEWER]],
    note: torn(NEWER, 4),
  },
  {
    name: "append tie, longer at canonical, shorter spelled",
    plans: [["lowercase", OLDER], ["plain", NEWER]],
    note: torn(NEWER, 4),
  },
  {
    name: "diverged tie, torn source shorter at canonical, longer spelled",
    plans: [["plain", OLDER], ["lowercase", DIVERGED_LONG]],
    note: torn(OLDER, 9),
  },
  {
    name: "diverged tie, torn source shorter spelled, longer at canonical",
    plans: [["lowercase", OLDER], ["plain", DIVERGED_LONG]],
    note: torn(OLDER, 9),
  },
  {
    name: "diverged tie, two spelled keys",
    plans: [["lowercase", OLDER], ["raw slashes", DIVERGED_LONG]],
    note: torn(OLDER, 9),
  },
  {
    name: "three-way tie, torn source at canonical",
    plans: [
      ["plain", OLDER],
      ["lowercase", DIVERGED_LONG],
      ["raw slashes", `${DIVERGED_LONG}- 12:00 lunch\n`],
    ],
    note: torn(OLDER, 9),
  },
  {
    name: "three-way tie, torn source spelled",
    plans: [
      ["lowercase", OLDER],
      ["plain", DIVERGED_LONG],
      ["raw slashes", `${DIVERGED_LONG}- 12:00 lunch\n`],
    ],
    note: torn(OLDER, 9),
  },
  {
    name: "three-way append tie",
    plans: [
      ["plain", OLDER],
      ["lowercase", NEWER],
      ["raw slashes", `${NEWER}- 12:00 lunch\n`],
    ],
    note: torn(NEWER, 4),
  },
  {
    name: "tie where neither is the torn source",
    plans: [["plain", OLDER], ["lowercase", DIVERGED_LONG]],
    note: `${BEFORE}- 13:00 other app\n`,
  },
];

describe.each([true, false])("clock held through the heal: %s", (held) => {
  describe.each(scenarios)("$name", ({ name, plans, note }) => {
    it("a kill at any step converges on the unkilled result", async () => {
      plant(plans, note, held);
      await start();
      const expected = saf.text(PATH);
      const unkilledPlans = planFiles().length;
      const steps = trace.slice();
      const bad: string[] = [];
      for (const killMode of ["before", "during"] as const) {
        for (let n = 1; n <= steps.length; n += 1) {
          saf.reset();
          ops = 0;
          dead = false;
          trace = [];
          killAt = Number.POSITIVE_INFINITY;
          plant(plans, note, held);
          killAt = n;
          mode = killMode;
          await start();
          const at = trace[n - 1];
          dead = false;
          killAt = Number.POSITIVE_INFINITY;
          await start();
          dead = false;
          await start();
          if (saf.text(PATH) !== expected || planFiles().length !== 0) {
            bad.push(
              `${killMode} #${n} (${at}): note=${JSON.stringify(saf.text(PATH))} plans=${planFiles().length}`,
            );
          }
        }
      }
      const insideRekeep = bad.filter((b) => /^during .*json\.tmp\)/.test(b));
      const other = bad.filter((b) => !insideRekeep.includes(b));
      expect({ unkilledPlans, other }).toEqual({ unkilledPlans: 0, other: [] });
    });
  });
});

describe.each([
  { save: "deletes lines", next: BEFORE },
  { save: "appends", next: NEWER },
])("a save that $save beside an unread old plan", ({ next }) => {
  const spelled = saf.spelledUriOf(PATH, "lowercase");

  async function leaveOldPlan(): Promise<void> {
    saf.reset();
    ops = 0;
    dead = false;
    trace = [];
    killAt = Number.POSITIVE_INFINITY;
    plant([["lowercase", OLDER]], torn(OLDER, 3), false);
    saf.appStorage.failNextRead();
    await start();
    saf.put(PATH, OLDER);
    dead = false;
    ops = 0;
    trace = [];
  }

  async function save(): Promise<void> {
    try {
      await safAdapter.write(spelled, next);
    } catch {
      dead = true;
    }
  }

  it("a kill at any step never brings the old plan back over it", async () => {
    await leaveOldPlan();
    await save();
    const steps = trace.slice();
    const bad: string[] = [];
    for (const killMode of ["before", "during"] as const) {
      for (let n = 1; n <= steps.length; n += 1) {
        await leaveOldPlan();
        killAt = n;
        mode = killMode;
        await save();
        const atKill = saf.text(PATH);
        dead = false;
        killAt = Number.POSITIVE_INFINITY;
        await start();
        dead = false;
        await start();
        const note = saf.text(PATH);
        const kept = atKill === OLDER && note === OLDER;
        if (!kept && note !== next) {
          bad.push(`${killMode} #${n} (${steps[n - 1]}): ${JSON.stringify(note)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
