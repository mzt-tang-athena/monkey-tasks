import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Only the lane may hold the writer (ADR
// 20261210-how-the-app-writes-the-vault). tsc stops a `.write` call on
// the reader the app hands out; this lint rule stops a file from
// importing the writer at all. The probe file is linted by text, so no
// violation ever sits in the tree.

const app = path.resolve(import.meta.dirname, "../..");

describe("the writer's import", () => {
  it("fails eslint in a file outside lib/vault that imports it", async () => {
    const eslint = new ESLint({ cwd: app });

    const [outside] = await eslint.lintText(
      'import { writerOf } from "@/lib/vault/writer";\nvoid writerOf;\n',
      { filePath: path.join(app, "src/stores/writer-probe.ts") },
    );

    expect(outside.messages.map((message) => message.ruleId)).toContain(
      "no-restricted-imports",
    );
  });

  it("allows the lane inside lib/vault to import it", async () => {
    const eslint = new ESLint({ cwd: app });

    const [inside] = await eslint.lintText(
      'import { writerOf } from "./writer";\nvoid writerOf;\n',
      { filePath: path.join(app, "src/lib/vault/lane.ts") },
    );

    expect(inside.messages.map((message) => message.ruleId)).not.toContain(
      "no-restricted-imports",
    );
  });
});
