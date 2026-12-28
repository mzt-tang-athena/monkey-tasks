import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { vaultFiles } from "../vault";

const SERVER = "http://sync.test";
const TOKEN = "t".repeat(40);
const NOT_ANSWERING = "The task database stopped answering. Reload the page.";
const STATUS_REFRESH_MS = 10_000;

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

async function answerFirstReadLate(page: Page, ms: number) {
  await page.route("**/worker-*.js", async (route) => {
    const response = await route.fetch();
    const late = `{
      let answered = false;
      self.addEventListener("message", (event) => {
        if (!event.data.isSync || answered) return;
        answered = true;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms});
      });
    }`;
    await route.fulfill({ response, body: `${late}\n${await response.text()}` });
  });
}

async function letWorkerHang(page: Page) {
  await page.route("**/worker-*.js", async (route) => {
    const response = await route.fetch();
    const hang = `{
      const orders = new BroadcastChannel("hang");
      orders.onmessage = () => {
        orders.postMessage("hanging");
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
      };
    }`;
    await route.fulfill({ response, body: `${hang}\n${await response.text()}` });
  });
}

async function hangWorker(page: Page) {
  await page.evaluate(
    () =>
      new Promise((hanging) => {
        const orders = new BroadcastChannel("hang");
        orders.onmessage = hanging;
        orders.postMessage("hang");
      }),
  );
}

function stepClockOnEachRead(ms: number) {
  let now = performance.now();
  performance.now = () => (now += ms);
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

test("a database that answers late still opens", async ({ page }) => {
  await answerFirstReadLate(page, 1000);
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
});

test("a database worker that never loads says so", async ({ page }) => {
  await page.route("**/worker-*.js", (route) => route.abort());
  await page.goto("/settings");
  await expect(page.getByTestId("sync-error")).toHaveText(
    "The task database did not start. Reload the page.",
  );
});

test("a database worker that hangs while it opens says so", async ({ page }) => {
  await answerFirstReadLate(page, Infinity);
  await page.addInitScript(stepClockOnEachRead, 1000);
  await page.goto("/settings");
  await expect(page.getByTestId("sync-error")).toHaveText(NOT_ANSWERING);
});

test("a database worker that hangs later stops the page only once", async ({
  page,
}) => {
  await letWorkerHang(page);
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await hangWorker(page);
  await page.evaluate(stepClockOnEachRead, 1000);
  await page.clock.fastForward(STATUS_REFRESH_MS);
  await expect(page.getByTestId("sync-error")).toHaveText(NOT_ANSWERING);
  await page.evaluate(stepClockOnEachRead, 0);
  await page.clock.fastForward(STATUS_REFRESH_MS);
  await page.getByRole("button", { name: "Save sync settings" }).click();
  await expect(page.getByText("Enter the token")).toBeVisible();
  await expect(page.getByTestId("sync-error")).toHaveText(NOT_ANSWERING);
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
  const files = Object.keys(await vaultFiles(page));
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
