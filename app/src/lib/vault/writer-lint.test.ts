import path from "node:path";
import fs from "node:fs";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Only the lane may hold the writer (ADR
// 20261210-how-the-app-writes-the-vault). tsc stops a `.write` call on
// the reader the app hands out; this lint rule stops a file from
// importing the writer at all. The probes are linted by text, so no
// violation ever sits in the tree.

const app = path.resolve(import.meta.dirname, "../../..");

async function linterWithTheAppConfigLoaded() {
  const eslint = new ESLint({ cwd: app });
  await eslint.calculateConfigForFile(path.join(app, "src/lib/vault/writer.ts"));
  return eslint;
}

const eslint = await linterWithTheAppConfigLoaded();

function lint(text: string, fileName: string) {
  return eslint.lintText(text, { filePath: path.join(app, fileName) });
}

function ruleIds(results: { messages: { ruleId: string | null }[] }[]) {
  return results.flatMap((result) =>
    result.messages.map((message) => message.ruleId),
  );
}

describe("the writer's import", () => {
  it("fails eslint in a file outside lib/vault that imports it", async () => {
    const [outside] = await lint(
      'import { writerOf } from "@/lib/vault/writer";\nvoid writerOf;\n',
      "src/stores/writer-probe.ts",
    );

    expect(outside.messages.map((message) => message.ruleId)).toContain(
      "no-restricted-imports",
    );
  });

  it("allows the lane inside lib/vault to import it", async () => {
    const [inside] = await lint(
      'import { writerOf } from "./writer";\nvoid writerOf;\n',
      "src/lib/vault/lane.ts",
    );

    expect(inside.messages.map((message) => message.ruleId)).not.toContain(
      "no-restricted-imports",
    );
  });
});

describe("an adapter's import", () => {
  it("fails eslint in app code outside lib/vault", async () => {
    const results = await lint(
      'import { safAdapter } from "@/lib/vault/adapters/saf";\nvoid safAdapter;\n',
      "src/stores/adapter-probe.ts",
    );

    expect(ruleIds(results)).toContain("import/no-restricted-paths");
  });

  it("allows a test to build the memory vault", async () => {
    const results = await lint(
      'import { createMemoryVault } from "@/lib/vault/adapters/memory";\nvoid createMemoryVault;\n',
      "src/stores/adapter-probe.test.ts",
    );

    expect(ruleIds(results)).not.toContain("import/no-restricted-paths");
  });

  it("allows the lane inside lib/vault to import an adapter", async () => {
    const results = await lint(
      'import { createMemoryVault } from "./adapters/memory";\nvoid createMemoryVault;\n',
      "src/lib/vault/lane.ts",
    );

    expect(ruleIds(results)).not.toContain("import/no-restricted-paths");
  });

  it("fails eslint in a top-level file of lib", async () => {
    const results = await lint(
      'import { safAdapter } from "@/lib/vault/adapters/saf";\nvoid safAdapter;\n',
      "src/lib/adapter-probe.ts",
    );

    expect(ruleIds(results)).toContain("import/no-restricted-paths");
  });
});

describe("the writer's dynamic import", () => {
  it("fails eslint in a file outside lib/vault", async () => {
    const results = await lint(
      'export async function load() {\n' +
        '  return import("@/lib/vault/writer");\n' +
        "}\n",
      "src/stores/dynamic-writer-probe.ts",
    );

    expect(ruleIds(results)).toContain("import/no-restricted-paths");
  });

  it("allows the lane inside lib/vault to import it", async () => {
    const results = await lint(
      'export async function load() {\n  return import("./writer");\n}\n',
      "src/lib/vault/lane.ts",
    );

    expect(ruleIds(results)).not.toContain("import/no-restricted-paths");
  });
});

describe("a reader cast to the writer", () => {
  it("fails eslint outside lib/vault", async () => {
    const results = await lint(
      'import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";\n' +
        "export function remove(reader: VaultReader) {\n" +
        '  return (reader as VaultWriter).remove("memory://vault/Tasks/Call.md");\n' +
        "}\n",
      "src/stores/cast-probe.ts",
    );

    expect(ruleIds(results)).toContain("no-restricted-syntax");
  });

  it("allows the lane inside lib/vault", async () => {
    const results = await lint(
      'import type { VaultReader, VaultWriter } from "./adapter";\n' +
        "export function remove(reader: VaultReader) {\n" +
        '  return (reader as VaultWriter).remove("memory://vault/Tasks/Call.md");\n' +
        "}\n",
      "src/lib/vault/lane.ts",
    );

    expect(ruleIds(results)).not.toContain("no-restricted-syntax");
  });

  it("fails eslint through a type alias outside lib/vault", async () => {
    const results = await lint(
      'import type { VaultReader, VaultWriter } from "@/lib/vault/adapter";\n' +
        "type Writer = VaultWriter;\n" +
        "export function remove(reader: VaultReader) {\n" +
        '  return (reader as Writer).remove("memory://vault/Tasks/Call.md");\n' +
        "}\n",
      "src/stores/alias-cast-probe.ts",
    );

    expect(ruleIds(results)).toContain("no-restricted-syntax");
  });

  it("fails eslint through a qualified type outside lib/vault", async () => {
    const results = await lint(
      'import type * as Vault from "@/lib/vault/adapter";\n' +
        "export function remove(reader: Vault.VaultReader) {\n" +
        '  return (reader as Vault.VaultWriter).remove("memory://vault/Tasks/Call.md");\n' +
        "}\n",
      "src/stores/qualified-cast-probe.ts",
    );

    expect(ruleIds(results)).toContain("no-restricted-syntax");
  });
});

describe("a task note's writes", () => {
  function sources(dir: string): string[] {
    return fs
      .readdirSync(path.join(app, dir), { recursive: true })
      .map((entry) => path.join(app, dir, String(entry)))
      .filter(
        (file) =>
          (file.endsWith(".ts") || file.endsWith(".tsx")) &&
          !file.endsWith(".test.ts") &&
          !file.endsWith(".test.tsx"),
      );
  }

  it("goes through the patch function or a create, never a raw write", () => {
    const files = [
      ...sources("src/stores"),
      ...sources("src/features"),
      ...sources("src/app"),
    ];
    const raw = files.filter((file) =>
      /\.write\(/.test(fs.readFileSync(file, "utf8")),
    );
    expect(raw.map((file) => path.relative(app, file))).toEqual([]);
  });
});
