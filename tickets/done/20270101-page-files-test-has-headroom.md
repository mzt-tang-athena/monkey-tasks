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
the time:

- The test read every table back through JavaScript up to three times,
  then compared the rows. This took about 58% of each step.
- It built the same starting browser from nothing. This took about 20%.

Each test now builds that browser once. Every refused change starts from
a copy of its files. The test compares the bytes SQLite holds, through
SQLite's own `serialize`. Equal bytes mean equal rows. When they differ,
it prints the rows of both databases and the number of the change.

The case that failed took 1.2 s on a quiet laptop and now takes 0.46 s.
Next to 10 busy loops it took 2.5 s and now takes 1.0 s. These are
medians of 10 and of 8 runs. Its slowest run next to the loops took
4.1 s and now takes 1.6 s.
No run of any test in the file passed 2.4 s. That slowest one is the
test of a first start. It gained little, because its 122 starts are all
different work.

The file refuses the same 708 changes as before. The database has the
same bytes after each. Nine faults in the storage code fail the same
tests before and after.

One neighbour in `open.web.test.ts` has less room. Its name is "takes a
pull whole or not at all, with any amount of room left". It took 2.5 to
3.1 s next to the same loops. It builds its browser once already. Most
of its time is the 38 pulls it checks, so it needs its own look.
