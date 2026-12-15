import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";

/**
 * Ticket 20261214-web-build-on-the-db. The web build opens the task
 * database in a worker, which needs a cross-origin isolated page, and it
 * syncs from Settings. Tasks still read from the memory vault, so these
 * checks read the database through the sync card.
 */

const SERVER = "http://sync.test";
const TOKEN = "t".repeat(40);

async function serveEmptyPull(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.route(`${SERVER}/**`, async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: cors,
      contentType: "application/json",
      body: JSON.stringify({ changes: [], seq: 0, now }),
    });
  });
}

async function saveServer(page: Page, url: string) {
  await page.getByLabel("Server").fill(url);
  await page.getByLabel("Token").fill(TOKEN);
  await page.getByRole("button", { name: "Save sync settings" }).click();
}

test("the page is cross-origin isolated, so the database worker can run", async ({
  page,
}) => {
  const response = await page.goto("/settings");
  const headers = response?.headers() ?? {};
  expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
  expect(headers["cross-origin-embedder-policy"]).toBe("credentialless");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

test("Settings shows the sync card, read from the database", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await expect(page.getByTestId("sync-unsent")).toHaveText("Nothing waiting");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  await expect(page.getByLabel("Server")).toHaveValue(/^http:\/\/localhost:\d+$/);
});

test("a failed sync leaves its reason in the database across a reload", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await page.route(`${SERVER}/**`, (route) => route.abort("connectionrefused"));
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-error")).toHaveText("Cannot reach the server");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("sync-error")).toHaveText("Cannot reach the server");
});

test("a good pull is remembered after the page reloads with no server saved", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await serveEmptyPull(page);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
});

test("the server and token stay in the browser, not in the vault", async ({
  page,
}) => {
  await page.goto("/settings");
  await serveEmptyPull(page);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  const saved = await page.evaluate(() => localStorage.getItem("monkey-tasks.sync"));
  expect(JSON.parse(saved ?? "null")).toEqual({ url: SERVER, token: TOKEN });
  const files = await page.evaluate(() => Object.keys(globalThis.__vault?.files() ?? {}));
  expect(files.some((path) => path.includes("monkey-tasks.sync"))).toBe(false);
});

test("a bare address takes the page's scheme", async ({ page }) => {
  await page.goto("/settings");
  await serveEmptyPull(page);
  await page.getByLabel("Server").fill("sync.test");
  await page.getByLabel("Token").fill(TOKEN);
  await page.getByRole("button", { name: "Save sync settings" }).click();
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  const saved = await page.evaluate(() => localStorage.getItem("monkey-tasks.sync"));
  expect(JSON.parse(saved ?? "null").url).toBe("http://sync.test");
});

test("a second tab says the database is open in the first", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const other = await page.context().newPage();
  await other.goto("/settings");
  await expect(other.getByTestId("sync-error")).toHaveText(
    /open in another tab/,
  );
  await expect(page.getByTestId("sync-error")).toHaveText("None");
});
