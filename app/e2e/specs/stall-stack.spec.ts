import { expect, test } from "../fixtures";
import { attachStallDebugger, stalledStack } from "../stall";

test("a page whose script spins names the spinning function", async ({ page }) => {
  await page.goto("/");
  const debug = await attachStallDebugger(page);
  const spinning = page
    .evaluate(function spinsForever() {
      for (;;) {
        Math.random();
      }
    })
    .catch(() => "closed");
  await new Promise((resolve) => setTimeout(resolve, 200));

  const stack = await stalledStack(debug);

  expect(stack).toContain("paused:");
  expect(stack).toContain("spinsForever");
  await page.close();
  expect(await spinning).toBe("closed");
});
