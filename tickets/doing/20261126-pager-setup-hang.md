---
title: A pager test hangs in setup under load
created: 2026-11-26
priority: normal
assignee: work-laptop
pr: 422
depends: []
---

## Spec

In full `pagers.spec.ts` runs, one test sometimes hangs 30 s in
`beforeEach`, at the sort button click. Two lanes saw it on
2026-11-26, a different test each time. It never hit in 120 isolated
runs, and CI saw the same wait time out once on PR #244.

- Reproduce it under two workers with the CPU loaded, and record the
  rate.
- Find the cause: the sort click landing before the toolbar settles,
  or a runner stall.
- Fix the cause. Never raise the timeout.

## Acceptance

- [ ] The report names the rate and the cause.
- [ ] Full pagers runs, two workers, pass with no setup hang.

## Findings

Not reproduced on 2026-11-26. Rates, two workers, CPU loaded:

- Full pagers, 4 busy loops on 4 cores: 8 runs, 0 hangs.
- Full pagers, 10 busy loops, load 15: 2 runs, 0 hangs.
- One unloaded full run: 0 hangs.
- Setup only (goto, Main, sort, Due), 8 busy loops: 300 runs
  (150 per project), 0 hangs.
- About 1,200 setups in all, 0 hangs.

What the two kept records say:

- CI on PR #244: the sort click started and never finished.
- A lane: stuck at "waiting for element to be visible, enabled and
  stable" with the button resolved and visible.
- Both need the page to answer. The stable check and the click ack
  both ride on a frame. The Main tab click had passed already.
- That fits a stalled page or runner.
- A toolbar still settling would not hold a static button
  unstable for 30 s.
- I infer this and have not shown it. No lane kept a hang trace.

Next hang: keep the trace and read the page's last frame time. The
loop scripts are in the lane's evidence folder.

## 2026-12-04: a trace from CI run 47237695505

Main's run 47237695505 failed `[reduced-motion] sheet-drag.spec.ts:60`
at head `976f215`. The trace is in the run's `playwright-report` artifact,
id 15790895981, kept until about 2026-12-11.

- The press is a row press in `openEditor` in `sheet-drag.spec.ts`, not
  the sort button. The pattern reaches past `pagers.spec.ts`.
- The last screencast frame is at 749190.563.
- The click log says "performing click action" on `task-row:Call Mum`
  at 749245.112, a 55 ms gap after that frame.
- No ack came back for that click (callId `sjjw@20794`). The test timed
  out at 778246.
- The page had settled: the action snapshot shows the pager at rest,
  and Playwright's actionability and hit-target checks passed.

This is the first trace of a hang. It matches the stalled-page reading
above: the page stopped drawing frames after the click action started.
It does not name the cause.

## 2026-12-21: the CI rate, and what a stall stops

The rate, from the logs of every CI run since 2026-11-26, rerun
attempts too. About 440 runs of 681 tests held four setup stalls:

- 45767945699 try 1, `pagers.spec.ts:572`, 11-26.
- 46328409804, `reorder.spec.ts:714`, 11-30.
- 47237695505, `sheet-drag.spec.ts:60`, 12-04.
- 48660169483 try 1, `reorder.spec.ts:282`, 12-10.

That is about 1 run in 110, or 1 test in 75,000. Each hung a press
in setup, right after `openMain`. All four ran in `reduced-motion`.
Every trace has expired.

Not reproduced here. The probe ran goto, `openMain` and
`useDueOrder` 25 times a test, for 40 tests. It used two workers and
six busy loops, at host load 40 to 48 on 10 cores. Each project
ran 500 setups, and none stalled. That ran on a Mac. CI and the
lanes run Linux, where the GPU process may differ too.

What each kind of stall stops, by fault injection on the Mac:

- A stopped GPU process stops native frames, nothing else.
- Then a mouse move never acks, and the stable check waits.
- A press, a release and DOM calls still answer.
- The 12-04 click stuck after "performing click action".
  That fits a frame stall.
- The 11-30 run stuck in "scrolling into view", a DOM call.
- That call answered with no frames on the Mac.
- By inference, 11-30 points to a silent main thread.

One cause or two, the logs cannot say. The suite now writes a hang
report on every timeout (`app/e2e/hang-report.ts`). The CI log
prints it under the failure, as it prints the trace's path today,
so it outlives the trace. It says if the main thread answers and if
frames come. It says if the test clock's timers fire, and gives each
process's CPU per second. A silent main thread in a renderer on a
busy core points to a script loop. On an idle core, it points to a
blocked thread.

Why all four ran in `reduced-motion` is open. The odds are 1 in 16
by chance.

Next hang: read the report from the job log, then fix that part.

## 2027-01-01: the first hang report, and a cause that fits

CI run 53103225974, `e2e-web (1)`, hung in `pagers.spec.ts:659`, in
`beforeEach`, at the sort press. It ran in `motion`, so the stall is
not tied to `reduced-motion`. The hang report says:

- The main thread answers, and the test clock's timers fire.
- Native frames stopped.
- CPU per second: renderer 87 ms, browser 5, GPU 0.

Chrome has a known fault that reads like this, a lost wake-up in the
code that paints tiles. The ADR
`20270101-e2e-chrome-draws-with-one-raster-job` explains it. The
Chromium report is 590693531. We could not open it. Chromium's main
branch still has the same code, so we expect no fix yet.

What we checked, and what each check says:

- CI runs the headless shell 161.0.8219.4, drawing in software.
- The faulty file is the same in Chrome 156, 161 and today's main.
- Both of our Playwright versions carry it.
- The app uses the background job right after the Main press.
- `motion`: 64 background jobs in 30 setups, all after that press.
- `reduced-motion`: none in 30 setups at full speed.
- With a 4 times slower CPU, 7 in 10 setups. CI is slower too.
- With `--disable-best-effort-tasks`: none in 30 setups.
- Chrome can finish a commit without blocking the page's script.
- A page then answers until its script changes a layer.
- That fits this case and 12-04, which answered.
- It also fits 11-30, which looked like a silent main thread.

What the theories lost on:

- We rule out three theories by inference only.
- A hidden page: each test has its own page.
- The other worker: it has its own browser.
- The test clock: it leaves native frames alone.

A stopped GPU process is unlikely, by fault injection on a Mac:

- It leaves the renderer at 3 ms of CPU per second.
- The hang on CI used 87 ms. We infer that its compositor still got
  ticks. That report had no compositor reading.
- The new report then reads `compositor unread`.
- The lost wake-up should read `compositor waits for tiles`.

What other projects say they measured with the switch, hangs in runs.
We copied these counts and did not rerun them:

| Project | Without | With |
| --- | --- | --- |
| [chopin #1633](https://github.com/githubnext/chopin/pull/1633) | 3 in 3,136 | 0 in 4,000 |
| [afktory #929](https://github.com/u-stem/afktory/pull/929) | 15 in 3,840 | 0 in 1,380 |
| [Kronikol #305](https://github.com/lemonlion/Kronikol/pull/305) | 12 in 112 | 0 in 245 |
| [zoonk #3991](https://github.com/zoonk/zoonk/issues/3991) | 5 in 7.7 h | 0 in 7.7 h |

What we changed:

- The suite starts Chrome with `--disable-best-effort-tasks`.
- `raster-jobs.spec.ts` fails when it sees the background job run. On a
  busy machine it can miss it, as in 12 of 30 runs without the switch.
- The hang report names a compositor that waits for tiles.

Not proven: we have not made our own suite hang. A Mac gives the
background job its own threads, by our reading of the source. The
fault should then need Linux. A Linux run needs Chromium's system
libraries, which the laptop's Linux images lack.

Next:

1. Loop the setup on Linux, as a normal user on 4 CPUs. Keep the
   renderer's threads busy with `WebAssembly.compile`.
2. Compare the switch on and off. Look for
   `compositor waits for tiles` in the hang report.
3. Close this ticket if only the runs without the switch hang.

The old rate is 1 hang in 110 CI runs. About 330 runs with no hang
would show it too.

## 2027-01-02: the fault happens on Linux, and the switch stops it

The fault is real in the Chrome that CI runs, and the switch prevents
it. Our own app did not hang, so the link to our CI hangs is strong but
not proven.

It ran in an Ubuntu container, as a normal user. The browser was
version 161.0.8219.4 of the headless shell. Two took turns, one with the
switch and one without, so the load was equal. `WebAssembly.compile`
kept the renderer's threads busy. We set the size of each run first. The
first row fell short of its 100 setups, since each hang costs 28 s.

| Run | CPUs | Without the switch | With it |
| --- | --- | --- | --- |
| One slow tile, 60 jumps | 4 | 53 hangs in 77 | 0 in 77 |
| App setup, then 10 tab presses | 2 | 0 in 2,380 | 0 in 2,380 |
| App pilots | 1, 2, 4 | 0 in 606 | 0 in 606 |

The small page has one tile that takes 15 to 60 ms to paint. It sits one
screen ahead. The page changes it, then jumps to it 0 to 40 ms later.
Two earlier small pages with many tiles never hung, in 534 setups.

All 53 hang reports read the same, and again 5 s later:

- The main thread answers, and the timers fire.
- Native frames stopped.
- The compositor waits for tiles.

That matches run 53103225974 in each part that run could read. It had
no compositor reading.

One trace, in ms from when the frame starts to wait:

```
 -50.11  background job starts the slow tile
   0.00  the page has jumped, and the frame waits for that tile
   0.58  foreground job runs, has no tile to paint, and ends
   5.25  background job finishes the tile and gives up its thread
   5.26  the same thread starts a WebAssembly compile task
         11,099 more tasks run on these threads in 10 s
         no raster job, and no "tiles are ready" step
```

All eight saved traces show this. Two come from the pilot. The thread
went to other work within 7 µs each time.

What the numbers say, at 95 % confidence:

- With the switch, the small page hangs in under 4 % of setups.
- Without it, that page hung in 69 %.
- The app hangs in under 1 in 790 setups at this load.
- That is under 1 in 3,900 tab slides. Half of the setups asked for
  reduced motion, where the pager cuts and does not slide.
- CI's rate is 1 in 75,000 tests, so this run could miss it.

The app does come close. In six short traces, the background job gave up
its thread 10 times while a frame waited. Each frame still went on. We
infer that another tile's job woke it.

What differs from CI:

- The container is ARM, and CI is x64.
- The fault is a missing step in code that both share.
- We expect it on x64 too, at another rate. We did not test it.
- Tracing was on in every run in the table, and CI has none.
- The app build was `e7746fda`, from before the switch landed.

CI since the switch landed: 42 runs of the web suite, no hang.

Next: close this ticket after about 330 CI runs with no hang, counted
from `b58f0e00`, where the switch landed. If a hang report says
`compositor waits for tiles` with the switch on, the fix is wrong or
incomplete.

## Outcome

(filled in before moving to done/)
