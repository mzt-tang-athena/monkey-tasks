---
title: Pager origin layout flake
created: 2026-12-22
priority: normal
assignee: work-laptop
pr: 356
depends: []
---

## Spec

`pagers.spec.ts:1186` ("a page lays out at the pager's origin") read
x=10 where it expected 0 on #346's first CI run. A rerun of the same
head passed. The test reads the layout once without retrying.

Make the test wait for a settled layout before it reads the origin.

## Acceptance

- [x] The test waits for a settled layout.
- [x] 20 repeat runs of the test pass.

## Outcome

Cause: the test read during a slide that `openMain` started. The app
rests at the origin.

- A fresh start lands on Today. `openMain` presses Main, which slides
  the list pager one page over 220 ms.
- `openMain` returned on the tab's commit, with the slide in flight.
- The spec's first read (line 1204) took the live page's box there.
- CI traces of runs 51219280334 and 51197775760 show it. The reads
  ran while the track moved from -372 px to -395 px of -400 px.
- Run 50982882110 failed the same line with x=10.
- Playwright 1.66.1 (#346) reaches the read sooner after the click,
  so the race failed more often.
- A per-frame trace locally: x goes 400, 3.6, 1.5, 0.2, 0, then
  stays 0 with `left: 400px; transform: translateX(-400px)`.

The same premise failed twice before: "`openMain` returns with the
pager at rest". PR 263 polled the spec's second read, and #346 scoped
a `sort-default` query to the live page. This fix removes the premise.

- `expectPagerAtRest` waits until a pager holds no neighbour preview.
  The pager drops its last preview when its track lands on the live
  page. That is the pager's own rest state.
- `openMain` waits for it, so every caller starts from rest.
- The spec reads once after rest, for both reads. It no longer polls
  x, so a page that only touched 0 now fails.
- `reorder.spec.ts`'s own `openMain` goes through the shared one.

Proof, `pagers.spec.ts:1186` in `motion`, 50 repeats, 2 workers, with
8 CPU burners:

| Build | Failed at the origin read |
|---|---|
| main `044a7b20` | 16 of 50, x from 1 to 24 |
| this branch | 0 of 100, in two runs |

The `reduced-motion` project passed 50 of 50 the same way. A run under the box's own load on main failed 46 of 50 there. The
full web suite passed locally: 790 passed, 29 skipped.

Separate: 3 of 100 main runs hung in `beforeEach` on the sort click.
That is ticket `20261126-pager-setup-hang`. Another 3 timed out while
the box launched a browser under load.
