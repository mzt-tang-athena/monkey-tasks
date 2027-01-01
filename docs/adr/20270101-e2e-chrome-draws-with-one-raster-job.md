# The web suite's Chrome draws with one raster job

- **Status:** accepted
- **Date:** 2027-01-01

## Context

About once in 110 CI runs, a page in the web suite hangs in setup. The
press that waits for a frame then times out after 30 s. Ticket
`20261126-pager-setup-hang` holds the five cases. One of them looked
like a silent main thread instead.

On 2027-01-01 a hang report read one of them for the first time. The
page's script answered. Native frames had stopped. That fits a known
fault in Chrome. On 2027-01-02 we made that fault happen on Linux, in the
Chrome that CI runs. We have not proven that it stopped our own page.

Chrome paints a page in tiles. CI has no GPU, so worker threads in the
renderer paint them. Chrome splits that work into two jobs:

- The foreground job paints tiles the next frame needs.
- The background job paints tiles near the screen, ahead of need.

The fault is a lost wake-up between the two:

1. The background job starts a tile that is off the screen.
2. The page moves, and the next frame now needs that tile.
3. The job finishes the tile, but other work wants the thread.
4. The background job gives up its thread and wakes nobody.
5. The step that says "the tiles are ready" never runs.

The new frame then waits for good. The code is
`CategorizedWorkerPoolJob::Run` in Chromium's
`cc/raster/categorized_worker_pool.cc`. Chrome 161, which CI runs, has
that code, and so does Chromium's main branch today. The Chromium report
is [590693531](https://issues.chromium.org/issues/590693531). We could
not open it. We know its number from other projects that cite it.

Our list pager sets this up. A tab press slides the next page in, so
tiles that were off the screen become needed while they paint.

On Linux both jobs share one small set of threads, and the traces show
it. macOS gives the background job its own, by our reading of the source.
That would explain why our Macs never showed the fault.

We built a small page where the next frame waits for one slow tile, and
kept the threads busy. Setups with and without the switch took turns:

| Page | Without the switch | With it |
| --- | --- | --- |
| One slow tile | 53 hangs in 77 | 0 in 77 |
| Our app, on 1, 2 and 4 CPUs | 0 in 2,986 | 0 in 2,986 |

We saved a trace for eight hangs, two of them from the pilot. In each,
the background job finished the tile, and its thread took other work
within 7 µs. The step that says "the tiles are ready" never ran again.

## Decision

The suite starts Chrome with `--disable-best-effort-tasks`. Chrome then
never starts the background job. It paints a tile once a frame needs it,
in the foreground job, which does not lose the wake-up.

We rejected these:

- A retry or a reload hides real faults too.
- `--num-raster-threads=1` still hung in
  [another project's runs](https://github.com/u-stem/afktory/pull/929).
- A newer Chrome has the same code, Chromium's main branch included.
- An older Chrome has it too. Our first four cases ran on Chrome 156.

## Consequences

Chrome also holds back its other lowest-priority work until it closes.

Chrome paints a tile off the screen later than a user's Chrome does. Only
`pagers.spec.ts` compares pictures, and it passes with the switch. The
other motion checks read styles, layout and timing from the page.

`raster-jobs.spec.ts` can catch the background job running again, such
as after Chrome drops the switch. On a busy machine the job may get no
turn, and the spec then passes. In one busy set it missed 12 of 30 runs
without the switch. It has never failed with the switch.

We did not make our own app hang. Its tiles paint in about 0.1 ms, so the
moment for the fault is short. The link to our hangs is the hang report.
The small page gives the one CI gave, in each part CI's could read. CI's
had no compositor reading. CI's Chrome is x64 and ours was ARM. The
fault is in the order of steps, so we expect it on both, at different
rates.

If a page still stops, the hang report says whether its compositor waits
for tiles. It said so in all 53 hangs. To read that in the suite, with
the switch on, would be a strong sign that this decision is wrong. A
trace would have to confirm it.

Drop the switch once we pin a Chrome with a fix for 590693531.
