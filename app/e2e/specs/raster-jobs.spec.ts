import { expect, test, type Page } from "@playwright/test";

type TraceEvent = {
  args?: { src_file?: string; src_line?: number };
};

const rows = 400;

const longPage = `<body>${Array.from(
  { length: rows },
  (_, row) => `<p style="height:80px;background:hsl(${row},60%,70%)">row ${row}</p>`,
).join("")}</body>`;

async function drawFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((done) => {
        const step = (left: number) =>
          left === 0 ? done() : requestAnimationFrame(() => step(left - 1));
        step(frames);
      }),
    count,
  );
}

test("the tiles ahead of the screen wait for the job that draws the screen", async ({
  page,
  browser,
}) => {
  await browser.startTracing(page, { categories: ["toplevel"] });
  await page.setContent(longPage);
  for (let turn = 0; turn < 10; turn += 1) {
    await drawFrames(page, 20);
    await page.evaluate(() => scrollBy(0, innerHeight));
  }
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: TraceEvent[];
  };

  const jobs = new Set(
    trace.traceEvents
      .filter(({ args }) => args?.src_file?.endsWith("categorized_worker_pool.cc"))
      .map(({ args }) => args?.src_line),
  );

  expect(jobs.size, "raster jobs that ran").toBe(1);
});
