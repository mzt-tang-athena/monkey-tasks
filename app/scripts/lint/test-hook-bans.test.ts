import path from "node:path";
import { expect, it } from "vitest";
import { app, loadedLinter } from "@/testing/loaded-linter";

async function hookBansIn(code: string): Promise<number> {
  const [result] = await loadedLinter.lintText(code, {
    filePath: path.join(app, "e2e/specs/lint-check.spec.ts"),
  });
  return result.messages.filter((message) => message.message.includes("testHook")).length;
}

it.each([
  "globalThis.__vault?.files();",
  "window.__vault.read('a.md');",
  "(globalThis as { __crash?: { read(): string } }).__crash?.read();",
  "globalThis['__setTheme']('budget');",
])("refuses a direct read of a test hook: %s", async (code) => {
  expect(await hookBansIn(code)).toBe(1);
});

it("allows a read through the helper", async () => {
  expect(await hookBansIn("void testHook(page, '__vault');")).toBe(0);
});
