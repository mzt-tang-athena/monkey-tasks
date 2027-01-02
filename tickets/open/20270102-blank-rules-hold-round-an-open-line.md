---
title: The blank rules hold round an open Journal line
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-quick-ticks-fold-in-the-journal]
---

## Spec

This code is in PR 419, which is not merged.

The page keeps one blank rule between the log and the open line.
A folded run is part of the log. No unit test holds that. On the branch
at `0f09f04b`, each of these edits to `journal-paper.tsx` passes all 764
journal tests that loaded:

- `logAbove` counts only `done` rows, not a run
- `logBelow` counts only `done` rows, not a run

The review also tapped a run with a line open on a higher block. The run
moved from 435 px to 491 px on a long page. The review said that the
field drops the blank rules around it, as on main. Reproduce that first.
Nobody ran it in a browser for this ticket.

## Acceptance

- [ ] While a line is open, the blank rules round the field stay
- [ ] A unit test reads the order of rows and rules round a run
- [ ] It opens a line above the run, and then one below it
- [ ] Both edits above fail that test
- [ ] A browser run says whether a tapped run still moves, and why

## Outcome

(filled in before moving to done/)
