---
title: The page files test has headroom on a busy machine
created: 2027-01-01
priority: normal
assignee: work-laptop
pr:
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

- [ ] The slowest test of the file is well under 5 s next to 10 busy loops
- [ ] Each test refuses as many file changes in turn as before
- [ ] At least three faults in `browser-files.ts` that fail the file today still fail it
- [ ] The file gains no timeout, retry, sleep or skip

## Outcome
