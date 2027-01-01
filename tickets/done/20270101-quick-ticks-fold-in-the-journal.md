---
title: Quick ticks fold into one line in the Journal
created: 2027-01-01
priority: normal
assignee: work-laptop
pr: 419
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
- [x] 4 quick ticks fold into one line, and 3 do not
- [x] A gap of 30 minutes joins, and 31 minutes splits
- [x] A block between two ticks splits the run
- [x] A tap opens and closes a run, and nothing above it moves
- [x] An untick inside an open run never closes it
- [x] A new tick joins an open run and leaves it open
- [x] "Done today" folds at 4 or more
- [x] A line still opens above and below a folded run
- [x] The button's name has the count, and its state says open or closed
- [x] The line fits 320 px with text at twice its size
- [x] The unit and browser tests fail without the change

## Outcome
`app/src/lib/journal/fold.ts` holds the rule, `FOLD_AT` and
`FOLD_GAP_MINUTES`. `components/fold-line.tsx` draws the line. ADR
`20270101-quick-ticks-fold-in-the-journal` has the choices and what they
cost.

- What the page has drawn, loose or folded, stays until you leave
- Each visit to the Journal starts folded
- A run opened at the page's end no longer scrolls away
- A tap 8 to 14 px below the text turns the run, also while a line is
  open or saving

`hooks/use-folds.ts` remembers each line as a stretch of the day, not as
a list of tasks. `fold-visits.test.ts` checks that over generated visits.

The shared press now hands Android the open or closed state of every
fold. Its Expand and Collapse actions press the control.

A release build ran on an emulator. It covered the target, the scroll
with the keyboard up, and the accessibility tree. Nobody has listened to
TalkBack read the page.
