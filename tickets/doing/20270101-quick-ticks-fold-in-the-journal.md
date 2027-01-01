---
title: Quick ticks fold into one line in the Journal
created: 2027-01-01
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec
The operator plans a focused stretch as a series of small tasks and ticks
them off one after another. The Journal then shows a long list of done
tasks, and the writing gets lost in it.

Fold a run of quick ticks into one line, such as "7 done by 14:41".

- A run is 4 or more ticks in a row. Each falls within 30 minutes of the
  one before, with no writing between them.
- A tap opens the run and shows the tasks as they look today. Another tap
  closes it.
- The "Done today" list folds at 4 or more too.
- This is display only. No note, task or sync data changes.

The rule is a pure function in `app/src/lib/journal/`. Its two numbers
have one name each.

## Acceptance
- [ ] 4 quick ticks fold into one line, and 3 do not
- [ ] A gap of 30 minutes joins, and 31 minutes splits
- [ ] A block between two ticks splits the run
- [ ] A tap opens and closes a run, and nothing above it moves
- [ ] An untick inside an open run never closes it
- [ ] A new tick joins an open run and leaves it open
- [ ] "Done today" folds at 4 or more
- [ ] A line still opens above and below a folded run
- [ ] A screen reader hears the count and whether the run is open
- [ ] The line fits 320 px with text at twice its size
- [ ] The unit and browser tests fail without the change

## Outcome
