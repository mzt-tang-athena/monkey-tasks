---
title: The page files test has headroom on a busy machine
created: 2027-01-01
priority: normal
assignee: work-laptop
pr: 423
depends: []
---

## Spec

`app/src/lib/task-db/browser-files.test.ts` came in with PR 405. On
2027-01-01 a full gate failed in it, on a branch that does not touch it.
The case "once" of "still holds after a reload what the page held" ran
into the 5 s default. It takes about 1.5 s alone and took 5.1 s inside
that gate.

The test refuses each file change of a pull in turn. For every change it
builds a new browser from nothing and plays the whole story. Other tests
in the file have the same shape.

Find where the time goes, then remove the repeated work. Do not raise,
keep or hide a timeout. Every file change refused today is still refused.

## Acceptance

- [x] The slowest test of the file is well under 5 s next to 10 busy loops
- [x] Each test refuses as many file changes in turn as before
- [x] At least three faults in `browser-files.ts` that fail the file today still fail it
- [x] The file gains no timeout, retry, sleep or skip

## Outcome

Two things repeated for each refused change. Together they took most of
the time. The shares are from the slowest test, as medians of 9 runs:

- The test read every table back through JavaScript up to four times,
  then compared the rows. This took 47%.
- It built the same starting browser from nothing. This took 27%.

Each test now builds that browser once. Every refused change starts from
a copy of its files. Two tests are about a Save or a pull. Their page
commits five times before the browser refuses anything. Those refusals
still meet a connection in use, as in the old test. The test of a first
start has no earlier commits, as before.

The test first compares the bytes SQLite holds, through SQLite's own
`serialize`. Equal bytes hold equal rows, so it reads no rows then. When
the bytes differ, it compares the rows and names the refused change. A
change to the app that only moves bytes passes.

After a refused first start, the reloaded database must hold the
finished schema. That is version 4, with the same tables and indexes as
in a browser that refused nothing. The old test caught a half-made
schema only by luck. Its sort failed on a table with one column.

The case that failed took 0.78 s on a quiet laptop and now takes 0.35 s.
Next to 10 busy loops it took 2.0 s and now takes 0.94 s. These are
medians of 10 and of 12 runs. In one run next to the loops, a test of
the old file hit the 5 s limit again. The slowest new test in those runs
took 2.1 s. The test of a first start gained the least, because its 122
starts are all different work.

The file refuses the same 708 changes as before, through the same file
operations. Each of the 26 storage faults that failed the old file still
fails it. Three of them now fail more of its tests.

One neighbour in `open.web.test.ts` has less room. Its name is "takes a
pull whole or not at all, with any amount of room left". It took 2.5 to
3.1 s next to the same loops. It builds its browser once already. Most
of its time is the 38 pulls it checks, so it needs its own look.
