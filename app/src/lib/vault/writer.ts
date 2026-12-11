import type { VaultReader, VaultWriter } from "./adapter";

/**
 * The one handle that changes the vault (ADR
 * 20261210-how-the-app-writes-the-vault). Only the lane calls this: a
 * lane job receives the writer it hands on, and every caller has a
 * reader. A lint rule keeps this import inside `lib/vault`.
 */
export function writerOf(reader: VaultReader): VaultWriter {
  return reader as VaultWriter;
}
