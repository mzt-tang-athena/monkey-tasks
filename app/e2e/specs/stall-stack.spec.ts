import { expect, test } from "../fixtures";
import { attachStallDebugger, stalledStack } from "../stall";

test("a page whose script spins names the spinning function", async ({ page }) => {
  const debug = await attachStallDebugger(page);
  await page.goto("/");
  const spinning = page
    .evaluate(function spinsForever() {
      for (;;) {
        Math.random();
      }
    })
    .catch(() => "closed");

  await expect
    .poll(() => stalledStack(debug), { timeout: 15_000 })
    .toMatch(/^page did not answer in \d+ ms\npaused \(other\): spinsForever[\s\S]*^spinsForever /m);

  await page.close();
  expect(await spinning).toBe("closed");
});

test("a page that spins when the test ends still tears down", async ({ page }) => {
  await page.goto("/");
  void page
    .evaluate(function spinsForever() {
      for (;;) {
        Math.random();
      }
    })
    .catch(() => "closed");
  await new Promise((resolve) => setTimeout(resolve, 500));
});
