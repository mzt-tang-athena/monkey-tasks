import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { VaultSeed } from "../src/lib/vault/adapters/memory";
import { testHook } from "./test-hooks";

/**
 * The page's memory vault, through `globalThis.__vault` (ticket 0051).
 * The web build has the hooks only when it is made with
 * `EXPO_PUBLIC_VAULT_TEST_HOOKS=1`, as `npm run web:export` does.
 */

/** The text of a note, by its path under the vault, or null. */
export async function noteText(page: Page, path: string): Promise<string | null> {
  const vault = await testHook(page, "__vault");
  return vault.evaluate((hook, path) => hook.read(path), path);
}

export async function vaultFiles(page: Page): Promise<VaultSeed> {
  const vault = await testHook(page, "__vault");
  return vault.evaluate((hook) => hook.files());
}

/** Write a note into the vault, as another app would. */
export async function putNote(page: Page, path: string, text: string) {
  const vault = await testHook(page, "__vault");
  await vault.evaluate((hook, { path, text }) => hook.write(path, text), { path, text });
}

/** The paths of the notes whose path starts with `prefix`, sorted. */
export async function notePaths(page: Page, prefix: string): Promise<string[]> {
  return Object.keys(await vaultFiles(page))
    .filter((path) => path.startsWith(prefix))
    .sort();
}

/** Fail the next `create` of one file. */
export async function failNextCreate(page: Page, fileName: string) {
  const vault = await testHook(page, "__vault");
  await vault.evaluate((hook, fileName) => hook.failNext("create", fileName), fileName);
}

/** Fail the next `write` of one file. */
export async function failNextWrite(page: Page, fileName: string) {
  const vault = await testHook(page, "__vault");
  await vault.evaluate((hook, fileName) => hook.failNext("write", fileName), fileName);
}

export async function slowVault(page: Page, latencyMs: number) {
  const vault = await testHook(page, "__vault");
  await vault.evaluate((hook, latencyMs) => hook.setLatency(latencyMs), latencyMs);
}

/** Slow every vault call, and fail the next `write` of one file. */
export async function slowVaultAndFailWrite(
  page: Page,
  latencyMs: number,
  fileName: string,
) {
  await slowVault(page, latencyMs);
  await failNextWrite(page, fileName);
}

/**
 * Come back to the browser tab. The browser fires `visibilitychange`,
 * and the store reads the vault again, as a phone does on its return to
 * the foreground.
 */
export async function returnToTab(page: Page) {
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
}

/**
 * Run the vault-check binary on a note the app just wrote, as a
 * blocking check: it throws when the note breaks the contract.
 */
export function vaultCheck(text: string, name: string): void {
  const root = mkdtempSync(join(tmpdir(), "e2e-vault-"));
  try {
    execFileSync(
      "node",
      [
        join(process.cwd(), "node_modules/.bin/vault-check"),
        "--stdin",
        "--path",
        `Dock/${name}`,
        "--vault",
        root,
        "--block",
      ],
      { input: text, encoding: "utf8" },
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
