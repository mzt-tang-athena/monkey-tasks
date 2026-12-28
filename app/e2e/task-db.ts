import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { Change } from "@mzt-tang-athena/schemas";

const PAGE_WITHOUT_THE_APP = "/no-app-here";
const STORAGE_FOLDER = "expo-sqlite";
const DATABASE = "tasks.db";
const JOURNAL = `${DATABASE}-journal`;
const PATH_BYTES = 512;
const HEADER_BYTES = 4096;

async function leaveTheApp(page: Page) {
  await page.route(`**${PAGE_WITHOUT_THE_APP}`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>No app</title>" }),
  );
  await page.goto(PAGE_WITHOUT_THE_APP);
  await expect
    .poll(() => page.evaluate(storageIsReleased, STORAGE_FOLDER), {
      message: "the app's worker lets go of the task database",
    })
    .toBe(true);
}

async function storageIsReleased(folder: string): Promise<boolean> {
  const root = await navigator.storage.getDirectory();
  const files = await root.getDirectoryHandle(folder);
  for await (const entry of files.values()) {
    try {
      const writable = await (entry as FileSystemFileHandle).createWritable();
      await writable.abort();
    } catch (error) {
      if ((error as DOMException).name === "NoModificationAllowedError") {
        return false;
      }
      throw error;
    }
  }
  return true;
}

async function storedFiles(page: Page): Promise<Map<string, Buffer>> {
  const files = await page.evaluate(
    async ({ folder, pathBytes, headerBytes }) => {
      const root = await navigator.storage.getDirectory();
      const entries = await root.getDirectoryHandle(folder);
      const found: [name: string, dataUrl: string][] = [];
      for await (const entry of entries.values()) {
        const file = await (entry as FileSystemFileHandle).getFile();
        const [path = ""] = (await file.slice(0, pathBytes).text()).split("\0");
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file.slice(headerBytes));
        });
        found.push([path.replace(/^\//, ""), dataUrl]);
      }
      return found;
    },
    { folder: STORAGE_FOLDER, pathBytes: PATH_BYTES, headerBytes: HEADER_BYTES },
  );
  return new Map(
    files.map(([name, dataUrl]) => [
      name,
      Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
    ]),
  );
}

async function readRows(page: Page, sql: string): Promise<Record<string, unknown>[]> {
  await leaveTheApp(page);
  const files = await storedFiles(page);
  const database = files.get(DATABASE);
  if (database === undefined) {
    throw new Error(`the browser holds no ${DATABASE}`);
  }
  const folder = mkdtempSync(join(tmpdir(), "e2e-task-db-"));
  try {
    writeFileSync(join(folder, DATABASE), database);
    const journal = files.get(JOURNAL);
    if (journal !== undefined) {
      writeFileSync(join(folder, JOURNAL), journal);
    }
    const db = new DatabaseSync(join(folder, DATABASE));
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export async function heldBackReasons(page: Page): Promise<string[]> {
  const rows = await readRows(page, "SELECT message FROM rejected ORDER BY id");
  return rows.map(({ message }) => String(message));
}

export async function storedTaskValues(
  page: Page,
  cells: Pick<Change, "row" | "column">[],
): Promise<unknown[]> {
  const rows = await readRows(page, "SELECT * FROM tasks");
  const tasks = new Map(rows.map((task) => [task.id, task]));
  return cells.map(({ row, column }) => tasks.get(row)?.[column]);
}
