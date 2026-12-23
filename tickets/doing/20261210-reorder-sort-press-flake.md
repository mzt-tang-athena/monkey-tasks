---
title: The reorder spec's sort press never lands
created: 2026-12-10
priority: normal
assignee: work-laptop
pr: 337
depends: []
---

## Spec

`app/e2e/specs/reorder.spec.ts:282` timed out at 30 s on CI for
PR #295, run 48660169483, attempt 1. A rerun passed. The step
`press(page, sort list)` never dispatched, and the radio click
after it started only after the timeout.

The PR #296 lane found it has a different cause from the Journal
link flake.

- Reproduce it locally with `--repeat-each` and parallel workers.
  Record the rate. Never raise a timeout.
- Find what sits under the press when it fails, and why.
- If the app is at fault, a user can hit it too. Fix the app.

## Acceptance

- [x] A recorded failure rate before the fix.
- [ ] The cause, from runtime evidence.
- [ ] Zero failures in the same run of at least 200 after.

## Findings

2026-12-21, work laptop, PR #337. Not reproduced. The cause is
still open. The suite now names it the next time CI hits it.

The same stall, four times on CI. Each is a press that waits 30 s
in reduced motion:

- 45767945699, PR #244: `pagers.spec.ts:572`, sort button.
- 46328409804: `reorder.spec.ts:714`, sort button.
- 47237695505, main: `sheet-drag.spec.ts:60`, a row press.
- 48660169483, PR #295: `reorder.spec.ts:282`, sort button.

What the logs show:

- Run 46328409804's call log stops at "scrolling into view
  if needed", after "element is visible, enabled and stable".
- That step is `DOM.scrollIntoViewIfNeeded`, which runs on
  the page's main thread. It never returned.
- The main thread stopped answering just after the stable
  check passed. The press itself is not at fault.
- A page made to spin here stalls a press the same way. The
  click never returns, and its call log just stops.
- The first stall is on PR #244, on 2026-11-26. No CI run from
  2026-10-17 to then has one, across about 1,000 runs.
- About 410 runs since then hold the four. That is about one
  stall in 100 runs.
- Two changes landed that day. 8bb9543 (#244) moved
  TanStack's cache notices to `queueMicrotask`.
- 7c84b30 drew cached rows on a cold start.
- A microtask loop would stall the page this way. These dates
  point at it, but no run has shown it.
- `20261126-pager-setup-hang` is the same stall. It holds the
  first and third runs above, and 1,200 more setups.

Rates on the laptop and on CI, before any change:

- `reorder.spec.ts:282`, 100 repeats, 4 workers: 0 of 200.
- `reorder.spec.ts`, 5 repeats, 6 workers: 0 of 225.
- Full suite, 2 repeats, 6 workers: 0 of 1,578.
- The reorder setup alone, reduced motion, 8 workers: 0 of
  2,000. The load average reached 86.
- In that run, a count of `queueMicrotask` calls in one task
  never passed 24.
- The same setup on CI, two pushes: 0 of 3,440.

What this PR adds instead of a fix:

- Each test's `page` turns its debugger on before it loads.
- A test that times out checks that the page answers. A page
  that does not gets paused, and the test attaches the stack.
- `stall-stack.spec.ts` proves a spinning page names its
  function.

Next: when a CI run times out on a press, read the attachment
"page script at the timeout". The console shows its first 300
characters: the answer and the frame names. The full stack is in
the shard's `playwright-report` artifact for 7 days. Fix what it
names, then run the setup 200 times to close this ticket.

## Outcome

(filled in before moving to done/)
