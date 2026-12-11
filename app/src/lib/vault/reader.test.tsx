import { describe, expect, it } from "vitest";
import type { VaultReader } from "./adapter";
import { defaultAdapter } from "./default-adapter";
import type { Vault } from "./vault-provider";

// The adapter the app hands out reads and lists, and cannot change the
// vault (ADR 20261210-how-the-app-writes-the-vault). Only the lane gets
// a writer. `tsc` is the test: a `.write`, `.create`, `.remove` or
// `.makeFolder` call on a reader fails the type check, and the unused
// `@ts-expect-error` lines fail it too if the reader grows one back.

type HookReader = Vault["adapter"];

/** Never called. The type check is the assertion. */
function writeFrom(reader: VaultReader) {
  // @ts-expect-error a reader has no write
  return reader.write;
}

/** Never called. The type check is the assertion. */
function writeFromHook(reader: HookReader) {
  // @ts-expect-error useVault hands out a reader, not a writer
  return reader.write;
}

/** Never called. The type check is the assertion. */
function writesFrom(reader: VaultReader) {
  return [
    // @ts-expect-error a reader has no create
    reader.create,
    // @ts-expect-error a reader has no remove
    reader.remove,
    // @ts-expect-error a reader has no makeFolder
    reader.makeFolder,
  ];
}

describe("the adapter the app hands out", () => {
  it("is the reader type, with no write calls", () => {
    const reader: HookReader = defaultAdapter();

    expect(reader.kind).toBe("memory");
    expect(typeof reader.read).toBe("function");
    expect(typeof reader.list).toBe("function");
    // The type checks above run at build time.
    expect([writeFrom, writeFromHook, writesFrom]).toHaveLength(3);
  });
});
