import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * The page's notes. Journal, Inbox and References sit in the memory
 * vault, through `globalThis.__vault`. Tasks, deeds, quests, series and
 * lists sit in the browser database, through `globalThis.__tasks`, as
 * the notes the export would write: `Tasks/Call Mum.md`, `Deeds/..`.
 * The web build has the hooks only when it is made with
 * `EXPO_PUBLIC_VAULT_TEST_HOOKS=1`, as `npm run web:export` does.
 */

const NO_HOOKS =
  "the web build has no test hooks: build it with npm run web:export";

function inTasks(path: string): boolean {
  return /^(Tasks|Deeds)\//.test(path);
}

/** The text of a note, by its path under the vault, or null. */
export function noteText(page: Page, path: string): Promise<string | null> {
  return page.evaluate(
    ({ path, tasks, missing }) => {
      const hooks = tasks ? globalThis.__tasks : globalThis.__vault;
      if (hooks == null) {
        throw new Error(missing);
      }
      return hooks.read(path);
    },
    { path, tasks: inTasks(path), missing: NO_HOOKS },
  );
}

/**
 * Write a note, as another app would. A task note replaces its row, so
 * a new note on an old path starts from nothing.
 */
export async function putNote(page: Page, path: string, text: string) {
  await page.evaluate(
    ({ path, text, tasks, missing }) => {
      const hooks = tasks ? globalThis.__tasks : globalThis.__vault;
      if (hooks == null) {
        throw new Error(missing);
      }
      if (tasks) {
        globalThis.__tasks!.putNote(path, text);
      } else {
        hooks.write(path, text);
      }
    },
    { path, text, tasks: inTasks(path), missing: NO_HOOKS },
  );
}

/** The paths of the notes whose path starts with `prefix`, sorted. */
export function notePaths(page: Page, prefix: string): Promise<string[]> {
  return page.evaluate(
    ({ prefix, tasks, missing }) => {
      const hooks = tasks ? globalThis.__tasks : globalThis.__vault;
      if (hooks == null) {
        throw new Error(missing);
      }
      return Object.keys(hooks.files())
        .filter((path) => path.startsWith(prefix))
        .sort();
    },
    { prefix, tasks: inTasks(prefix), missing: NO_HOOKS },
  );
}

/** The note text without the export's generated marker line. */
export function stripGenerated(text: string | null): string | null {
  return text == null ? null : text.replace(/^generated: .*\n/m, "");
}

/** Fail the next `create` of one vault note. */
export async function failNextVaultCreate(page: Page, fileName: string) {
  await page.evaluate(
    ({ fileName, missing }) => {
      if (globalThis.__vault == null) {
        throw new Error(missing);
      }
      globalThis.__vault.failNext("create", fileName);
    },
    { fileName, missing: NO_HOOKS },
  );
}

/** Fail the next `write` of one vault note. */
export async function failNextVaultWrite(page: Page, fileName: string) {
  await page.evaluate(
    ({ fileName, missing }) => {
      if (globalThis.__vault == null) {
        throw new Error(missing);
      }
      globalThis.__vault.failNext("write", fileName);
    },
    { fileName, missing: NO_HOOKS },
  );
}

/** Fail the next `create` of one task file. */
export async function failNextCreate(page: Page, fileName: string) {
  await page.evaluate(
    ({ fileName, missing }) => {
      if (globalThis.__tasks == null) {
        throw new Error(missing);
      }
      globalThis.__tasks.failNext("create", fileName);
    },
    { fileName, missing: NO_HOOKS },
  );
}

/** Fail the next `write` of one task file. */
export async function failNextWrite(page: Page, fileName: string) {
  await page.evaluate(
    ({ fileName, missing }) => {
      if (globalThis.__tasks == null) {
        throw new Error(missing);
      }
      globalThis.__tasks.failNext("write", fileName);
    },
    { fileName, missing: NO_HOOKS },
  );
}

/** Slow every task write, and fail the next `write` of one file. */
export async function slowVaultAndFailWrite(
  page: Page,
  latencyMs: number,
  fileName: string,
) {
  await page.evaluate(
    ({ latencyMs, fileName, missing }) => {
      if (globalThis.__tasks == null) {
        throw new Error(missing);
      }
      globalThis.__tasks.setLatency(latencyMs);
      globalThis.__tasks.failNext("write", fileName);
    },
    { latencyMs, fileName, missing: NO_HOOKS },
  );
}

/**
 * Come back to the browser tab. The browser fires `visibilitychange`,
 * and the store reads the database again, as a phone does on its return
 * to the foreground.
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
        join(
          process.cwd(),
          "../contracts/packages/schemas/dist/vault-check-bin.js",
        ),
        "--stdin",
        "--path",
        `Tasks/${name}`,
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
