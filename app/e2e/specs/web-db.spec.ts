import type { Page } from "@playwright/test";
import { formatStamp, type Change } from "@mzt-tang-athena/schemas";
import { expect, test } from "../fixtures";
import { heldBackReasons, storedTaskValues } from "../task-db";
import { vaultFiles } from "../vault";

const SERVER = "http://sync.test";
const TOKEN = "t".repeat(40);
const NOT_ANSWERING = "The task database stopped answering. Reload the page.";
const STATUS_REFRESH_MS = 10_000;
const PULL_PAGE = 500;
const WRITES_BEFORE_THE_STOP = 5;
const WORKER_STOPPED = "the test stopped the database worker";
const PAGE_ANSWERS_WITHIN_MS = 5_000;
const DESK = "desk-bbbbbbbb";

type UnstampedChange = Omit<Change, "stamp">;

const heldBackOnPurpose = new WeakMap<Page, number>();

test.afterEach("a feed holds back only what its test asked for", async ({ page }, testInfo) => {
  const expected = heldBackOnPurpose.get(page);
  if (expected !== undefined && testInfo.status === testInfo.expectedStatus) {
    expect(await heldBackReasons(page)).toHaveLength(expected);
  }
});

function madeUpTasks(count: number): UnstampedChange[] {
  return Array.from({ length: count }, (_, at) => {
    const cells = {
      name: `task ${at}`,
      title: `Made-up task ${at}`,
      created: "2026-10-26",
      body: "A made-up note",
    };
    return Object.entries(cells).map(([column, value]) => ({
      table: "tasks" as const,
      row: at.toString(16).padStart(20, "0"),
      column,
      value,
      node: DESK,
    }));
  }).flat() as UnstampedChange[];
}

async function serveFeed(
  page: Page,
  feed: UnstampedChange[] = [],
  { heldBack = 0 }: { heldBack?: number } = {},
) {
  heldBackOnPurpose.set(page, heldBack);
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
    const since = Number(new URL(route.request().url()).searchParams.get("since"));
    const changes = feed.slice(since, since + PULL_PAGE).map((change, at) => ({
      ...change,
      stamp: formatStamp({ ms: now, counter: since + at, node: DESK }),
    }));
    await route.fulfill({
      status: 200,
      headers: cors,
      contentType: "application/json",
      body: JSON.stringify({ changes, seq: since + changes.length, now }),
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

type Gated = Window & { gate?: Int32Array };

async function stopWorkerHalfwayThrough(page: Page, title: string) {
  const stopped = page.waitForEvent("console", (said) => said.text() === WORKER_STOPPED);
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", ({ data }) => {
          (window as Gated).gate ??= data.gate;
        });
      }
    };
  });
  await page.route("**/worker-*.js", async (route) => {
    const response = await route.fetch();
    const stop = `{
      let writesLeft = Infinity;
      self.addEventListener("message", ({ data }) => {
        if (JSON.stringify(data.data).includes(${JSON.stringify(title)})) {
          writesLeft = Math.min(writesLeft, ${WRITES_BEFORE_THE_STOP});
        }
      });
      const files = FileSystemSyncAccessHandle.prototype;
      const { write } = files;
      files.write = function (...args) {
        if (writesLeft-- === 0) {
          const gate = new Int32Array(new SharedArrayBuffer(4));
          self.postMessage({ gate });
          console.log(${JSON.stringify(WORKER_STOPPED)});
          while (Atomics.load(gate, 0) === 0);
        }
        return write.apply(this, args);
      };
    }`;
    await route.fulfill({ response, body: `${stop}\n${await response.text()}` });
  }, { times: 1 });
  return { workerStopped: () => stopped };
}


function letWorkerGoOn(page: Page) {
  return page.evaluate(() => Atomics.store((window as Gated).gate!, 0, 1));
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
  await serveFeed(page);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
});

test("a first pull longer than one page lands and stays after a reload", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const feed = madeUpTasks(150);
  expect(feed.length).toBeGreaterThan(PULL_PAGE);
  await serveFeed(page, feed);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  const asked = page.waitForRequest(`${SERVER}/pull?**`);
  await page.reload();
  expect(new URL((await asked).url()).searchParams.get("since")).toBe(
    String(feed.length),
  );
  expect(await storedTaskValues(page, feed)).toEqual(feed.map(({ value }) => value));
});

type Counted = Window & { waitsWithAChange?: number };

async function countWaitsWithAChange(page: Page) {
  await page.addInitScript(() => {
    const counted = window as Counted;
    counted.waitsWithAChange = 0;
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (message, options?: object) {
      if (message.isSync && JSON.stringify(message.data).includes("Made-up task")) {
        counted.waitsWithAChange!++;
      }
      postMessage.call(this, message, options);
    };
  });
  return () => page.evaluate(() => (window as Counted).waitsWithAChange);
}

test("the page never waits for the database to take in a change", async ({ page }) => {
  const waitsWithAChange = await countWaitsWithAChange(page);
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const feed = madeUpTasks(150);
  await serveFeed(page, feed);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  expect(await waitsWithAChange()).toBe(0);
  expect(await storedTaskValues(page, feed)).toEqual(feed.map(({ value }) => value));
});

test("the page takes typing while a pull lands", async ({ page }) => {
  const { workerStopped } = await stopWorkerHalfwayThrough(page, "Made-up task 0");
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const feed = madeUpTasks(1);
  await serveFeed(page, feed);
  await saveServer(page, SERVER);
  await workerStopped();
  await page
    .getByLabel("Server")
    .fill("http://typed-meanwhile.test", { timeout: PAGE_ANSWERS_WITHIN_MS });
  await expect(page.getByLabel("Server")).toHaveValue("http://typed-meanwhile.test");
  await page.clock.fastForward(STATUS_REFRESH_MS);
  await page.getByLabel("Token").fill("typed too");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  await letWorkerGoOn(page);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  expect(await storedTaskValues(page, feed)).toEqual(feed.map(({ value }) => value));
});

test("a page left while a pull lands goes on from the last whole page", async ({
  page,
}) => {
  const { workerStopped } = await stopWorkerHalfwayThrough(page, "Made-up task 149");
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const feed = madeUpTasks(150);
  await serveFeed(page, feed);
  await saveServer(page, SERVER);
  await workerStopped();
  const asked = page.waitForRequest(`${SERVER}/pull?**`);
  await page.reload({ timeout: PAGE_ANSWERS_WITHIN_MS });
  expect(new URL((await asked).url()).searchParams.get("since")).toBe(
    String(PULL_PAGE),
  );
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  expect(await storedTaskValues(page, feed)).toEqual(feed.map(({ value }) => value));
});

test("a pull that fills the storage says so, and lands once there is room", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const feed = madeUpTasks(145);
  const first = 80;
  const shown = feed.slice(0, first);
  await serveFeed(page, shown);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  shown.push(...feed.slice(first));
  const browser = await page.context().newCDPSession(page);
  const origin = new URL(page.url()).origin;
  const { usage } = await browser.send("Storage.getUsageAndQuota", { origin });
  await browser.send("Storage.overrideQuotaForOrigin", {
    origin,
    quotaSize: usage + 4096,
  });
  const syncNow = async () => {
    const asked = page.waitForRequest(`${SERVER}/pull?**`);
    await page.getByRole("button", { name: "Sync now" }).click();
    return Number(new URL((await asked).url()).searchParams.get("since"));
  };
  expect(await syncNow()).toBe(first);
  await expect(page.getByTestId("sync-error")).toHaveText(
    "This device's storage is full. Free some space, then sync again.",
  );
  await browser.send("Storage.overrideQuotaForOrigin", { origin });
  expect(await syncNow()).toBe(first);
  await expect(page.getByTestId("sync-error")).toHaveText("None");
  expect(await syncNow()).toBe(feed.length);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  expect(await storedTaskValues(page, feed)).toEqual(feed.map(({ value }) => value));
});

test("the card shows held back changes of more than a megabyte", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.getByTestId("sync-last")).toHaveText("Never");
  const unreadable = madeUpTasks(3)
    .filter((change) => change.column === "body")
    .map((change) => ({ ...change, column: "colour", value: "x".repeat(600_000) }));
  await serveFeed(page, unreadable as UnstampedChange[], { heldBack: 3 });
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  await expect(page.getByRole("button", { name: /^Drop / })).toHaveCount(3);
});

test("the server and token stay in the browser, not in the vault", async ({
  page,
}) => {
  await page.goto("/settings");
  await serveFeed(page);
  await saveServer(page, SERVER);
  await expect(page.getByTestId("sync-last")).toHaveText("Just now");
  const saved = await page.evaluate(() => localStorage.getItem("monkey-tasks.sync"));
  expect(JSON.parse(saved ?? "null")).toEqual({ url: SERVER, token: TOKEN });
  const files = Object.keys(await vaultFiles(page));
  expect(files.some((path) => path.includes("monkey-tasks.sync"))).toBe(false);
});

test("a bare address takes the page's scheme", async ({ page }) => {
  await page.goto("/settings");
  await serveFeed(page);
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
