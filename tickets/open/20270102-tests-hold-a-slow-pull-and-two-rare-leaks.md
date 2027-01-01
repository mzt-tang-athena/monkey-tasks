---
title: Tests hold a slow pull and two rare leaks
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

Three weak places in the test setup. None changes the app.

- **A timeout in waiting.** "takes a pull whole or not at all, with any
  amount of room left" in `app/src/lib/task-db/open.web.test.ts` runs 38
  pulls. Next to busy loops it took 2.5 to 3.1 s of its 5 s, measured for
  PR 423. Do less work per test. Do not raise the limit.
- **A thenable.** `whileTheStepRuns` in `app/src/testing/case-step.ts`
  ends a stalled call only for a real `Promise`. An `act` that
  returns another thenable runs on into the next test.
- **Two trees.** In one test, render two trees: one throws on unmount and
  one writes to storage then. The next test reads that write, because
  `aroundEach` in `app/src/testing/dom-setup.ts` does not clear storage
  after its first `cleanup()`.

## Acceptance

- [ ] The pull test takes under 1.5 s under the same load
- [ ] It still checks a full disk at each step
- [ ] A stalled thenable costs one test
- [ ] Storage is empty when each test starts

## Outcome

(filled in before moving to done/)
