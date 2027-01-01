# The web suite's Chrome draws with one raster job

- **Status:** accepted
- **Date:** 2027-01-01

## Context

About once in 110 CI runs, a page in the web suite stops drawing. The
press that waits for a frame then times out after 30 s. Ticket
`20261126-pager-setup-hang` holds the five cases.

On 2027-01-01 a hang report read one of them for the first time. The
page's script answered. Native frames had stopped. That matches a known
fault in Chrome.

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
that code. The Chromium report is
[590693531](https://issues.chromium.org/issues/590693531). No version
fixes it yet.

Our list pager sets this up. A tab press slides the next page in, so
tiles that were off the screen become needed while they paint.

We read one more thing in the source, and did not measure it. On Linux
both jobs share one small set of threads. macOS gives the background
job its own. That would explain why our Macs never showed the fault.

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

`raster-jobs.spec.ts` fails when the background job runs again, such as
after Chrome drops the switch.

We did not reproduce the hang here. The evidence is the matching code,
our own traces and other projects' counts, which the ticket lists. If a
page still stops, the hang report now says whether its compositor waits
for tiles. That result would prove this decision wrong.

Drop the switch once we pin a Chrome with a fix for 590693531.
