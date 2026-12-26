import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", async () => {
  const { sharedFakeAppFiles } = await import("@/testing/fake-app-files");
  return {
    Directory: sharedFakeAppFiles.Directory,
    File: sharedFakeAppFiles.File,
    Paths: { document: sharedFakeAppFiles.document },
  };
});

import { readBreadcrumbs, resetBreadcrumbs } from "@/lib/breadcrumbs";
import { sharedFakeAppFiles as appFiles } from "@/testing/fake-app-files";
import { parseDailyNote } from "./format";
import { dropLine, hasKeptLines, keepLine, keptLines, type KeptLine } from "./kept-lines";
import { openBlock } from "./writing";

const root = "content://vault";
const fresh: KeptLine = {
  id: 2,
  root,
  day: "2026-12-25",
  target: { kind: "new", time: "22:00" },
  text: "eggs",
  base: [],
  attempt: null,
};
const blocks = parseDailyNote("9:00\n- breakfast\n\n12:00\n- lunch\n");
const opened = openBlock(blocks, 1, 1, "2026-12-25");
const failedEdit: KeptLine = {
  ...opened,
  root,
  day: "2026-12-25",
  text: "lunch\ntea",
  baseLines: ["lunch"],
  attempt: { time: "12:00", lines: ["tea"], prior: 1 },
  tried: {
    at: opened.target.kind === "block" ? opened.target.at : { above: [], block: blocks[1], below: [] },
    base: ["lunch", "tea"],
    baseLines: ["lunch", "tea"],
    readBack: "missing",
  },
};

beforeEach(() => {
  appFiles.reset();
  resetBreadcrumbs();
});

describe("kept lines", () => {
  it("come back whole, in the order they were opened", () => {
    keepLine(fresh);
    keepLine(failedEdit);

    expect(keptLines(root)).toEqual([failedEdit, fresh]);
    expect(hasKeptLines()).toBe(true);
  });

  it("remember a save that took their block out, and that they found it gone", () => {
    const deletion = {
      ...failedEdit,
      text: "",
      tried: { at: null, base: [], baseLines: [] },
      strayed: true,
    };
    keepLine(deletion);

    expect(keptLines(root)).toEqual([deletion]);
  });

  it("hold the newest text of a line once", () => {
    keepLine(fresh);
    keepLine({ ...fresh, text: "eggs and toast" });

    expect(keptLines(root)).toEqual([{ ...fresh, text: "eggs and toast" }]);
  });

  it("stay with the vault folder they were typed in", () => {
    const elsewhere = { ...fresh, root: "content://other" };
    keepLine(elsewhere);

    expect(keptLines(root)).toEqual([]);
    expect(keptLines("content://other")).toEqual([elsewhere]);
  });

  it("go once dropped", () => {
    keepLine(fresh);
    dropLine(fresh.id);

    expect(hasKeptLines()).toBe(false);
    expect(appFiles.files.size).toBe(0);
  });

  it("say when the app could not keep one", () => {
    appFiles.failWrites();

    expect(keepLine(fresh)).toBe(false);
  });
});

describe("a kept file that does not hold a whole line", () => {
  const broken: Record<string, unknown> = {
    "no root": { ...failedEdit, root: undefined },
    "no day": { ...failedEdit, day: undefined },
    "a target of no kind": { ...failedEdit, target: { kind: "else" } },
    "a new line with a wrong time": { ...fresh, target: { kind: "new", time: 9 } },
    "a block with no address": { ...failedEdit, target: { kind: "block", at: {} } },
    "bullets that are not text": { ...failedEdit, base: [1] },
    "a torn attempt": { ...failedEdit, attempt: { time: "12:00" } },
    "a torn tried block": { ...failedEdit, tried: { base: [] } },
  };

  for (const [name, value] of Object.entries(broken)) {
    it(`is skipped, stays and leaves a breadcrumb: ${name}`, () => {
      const uri = "file:///documents/monkey-tasks-journal-line-9.json";
      appFiles.files.set(uri, JSON.stringify(value));

      expect(keptLines(root)).toEqual([]);
      expect(appFiles.files.has(uri)).toBe(true);
      expect(readBreadcrumbs().map((crumb) => crumb.detail)).toEqual([
        "kept line unreadable monkey-tasks-journal-line-9.json",
      ]);
      appFiles.files.set(uri, JSON.stringify(failedEdit));
      expect(keptLines(root)).toEqual([failedEdit]);
    });
  }
});
