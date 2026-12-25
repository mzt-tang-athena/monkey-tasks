---
title: The sheet drag spec waits on the sheet at rest
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

`restingTop` in `app/e2e/specs/sheet-drag.spec.ts:24-35` finds a
sheet's resting top edge by sampling. It reads the dialog's box,
waits 100 ms with `waitForTimeout`, reads it again, and wraps both in
`toPass()` until the two match. "Springs back from a short drag" uses
it twice. Two equal reads 100 ms apart do not prove the sheet rests.
A spring can pass the same point twice. A loaded runner can stall a
frame for more than 100 ms. The `toPass` retries until two samples
happen to agree.

`opened` at `:10-13` waits for `opacity` 1, the app's own signal.
Run 48747255992 failed there on attempt 1. The editor held opacity 0
for 5 s, and a rerun of the same head passed. That may be the
main-thread stall of `20261126-pager-setup-hang`, a guess.

#356 added `expectPagerAtRest` in `app/e2e/locators.ts`. It waits
for the pager's own rest state, not for two equal samples. The sheet
needs the same: a mark the sheet sets when its spring settles.

Reproduce on demand: shorten the 100 ms sample gap to 16 ms. Then run
`sheet-drag.spec.ts` with `--repeat-each=20 --workers=4` while 8 busy
loops load the CPU. Record each wrong top and each failure.

Expose the sheet's rest state (for example a `data-resting`
attribute set when the spring ends) and wait on it.

## Acceptance

- [ ] The shortened, loaded run fails before the change, at a
      recorded rate.
- [ ] `restingTop` holds no `waitForTimeout` and no `toPass`.
- [ ] The full loaded run passes 20 of 20 after the change.

## Outcome

(filled in before moving to done/)
