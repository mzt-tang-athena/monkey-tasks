import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkVault } from "../vault-check/check.js";
import { SAMPLE_DIR, buildSampleIndex } from "./build.js";

const sampleDir = join(import.meta.dirname, "..", "..", SAMPLE_DIR);

describe("the sample notes", () => {
  it("match the generated index; run `npm run sample:build` after an edit", () => {
    const index = readFileSync(join(sampleDir, "index.ts"), "utf8");

    expect(index).toBe(buildSampleIndex(sampleDir));
  });

  it("pass vault:check in the default seed", () => {
    expect(checkVault(join(sampleDir, "default"))).toEqual({
      notes: 30,
      findings: [],
    });
  });

  it("break in the repair seed the way the repair block shows", () => {
    expect(checkVault(join(sampleDir, "repair"))).toEqual({
      notes: 3,
      findings: [
        {
          file: "Tasks/Broken note.md",
          line: 2,
          kind: "invalid",
          reason: "created: a task note needs a created date",
        },
        {
          file: "Tasks/Descale the kettle.md",
          line: 5,
          kind: "warning",
          reason: 'alert weight "loud" is not harsh or quiet, so it is a normal reminder',
        },
        {
          file: "Tasks/Lists/Garden.md",
          line: 2,
          kind: "invalid",
          reason: 'kind: Invalid input: expected "[[lists]]"',
        },
        {
          file: "Tasks/Lists/Garden.md",
          line: 2,
          kind: "invalid",
          reason: "created: Invalid input: expected string, received undefined",
        },
      ],
    });
  });

  it("flags the reference note in the deeds seed", () => {
    expect(checkVault(join(sampleDir, "deeds"))).toEqual({
      notes: 3,
      findings: [
        {
          file: "Deeds/Brainstorm.md",
          line: 2,
          kind: "invalid",
          reason: "created: a deed note needs a created date",
        },
        {
          file: "Deeds/Brainstorm.md",
          line: 2,
          kind: "invalid",
          reason: "status: a deed needs a status",
        },
      ],
    });
  });
});
