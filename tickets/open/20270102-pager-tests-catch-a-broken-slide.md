---
title: The pager tests catch a broken slide
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

The swipe between pages can break and the unit tests stay green.
`pager.test.tsx` and `pager-math.test.ts` ran against each of these
changes to `app/src/components/motion/pager.tsx`, and all 25 tests passed
each time.

| Fault | What the user sees |
| --- | --- |
| The page commits on release, without the animation | A jump |
| The animation takes 0 ms | No slide |
| The track's `translateX` is always 0 | The page does not follow |
| The release passes a speed of 0 | A flick does not turn the page |

The browser specs were not run against them.

## Acceptance

- [ ] Each of the four faults fails a test
- [ ] The tests use the fake clock and no real waits

## Outcome

(filled in before moving to done/)
