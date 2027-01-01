# Quick ticks fold into one line in the Journal

- **Status:** accepted
- **Date:** 2027-01-01

## Context

The Journal logs each ticked task on its own line (ADR
`20261127-journal-tap-to-write`). The operator plans a focused stretch
as many small tasks and ticks them off one after another. The page then
shows a long list of done tasks, and the writing gets lost in it. They
asked for quick ticks to combine or collapse, and agreed to the rule
below on 2027-01-01.

## Decision

**The rule.** A run of 4 or more ticks folds into one line, such as
"7 done by 14:41". Each tick falls within 30 minutes of the one before,
and no block sits between them on the page. The "Done today" list has no
times, so it folds at 4. `lib/journal/fold.ts` holds the rule and its
two numbers. It changes what the page draws and nothing else.

**A tap opens a run, and another closes it.** The line stays in place,
and the rows open under it. A page that sits at its end does not scroll
to its new end. A tap on the line while you write first ends the writing
line. A tap on the page's header does the same.

**A run you tapped stays a run until you leave the Journal.** An untick
can leave fewer than 4 rows, or a gap wider than 30 minutes. The run
still keeps its line and stays open. A new tick joins it, and it stays
open. Only a tap closes it.

**Each visit starts folded.** A move to another tab or page folds every
run again. A return to the app from the phone's home screen does not.

**The edges.** A page holds one day, so a run stops at midnight. Ticks
that share a minute join. A tick with no time never joins a run with
times. The same rule holds on an earlier day that an unsaved line keeps
on the page.

**The line's target is 44 pt tall.** The text takes one ruled line of
28 pt. The target runs 16 pt into the blank rule below it. Opening
"Done today" adds a blank rule under its line, so the target never
covers the first row.

We rejected these options:

- Keeping a run open between visits, as Completed does on Lists. A run
  grows while you work, so the long list would be back on your return.
- Applying the rule at once to an open run. An untick would then close
  the run, or drop its line, under the reader's finger.
- Holding three loose ticks loose when a fourth lands while you look.
  A Journal left open on a desktop would then never fold.
- Folding by the hour or by time of day. A run that crosses the hour
  would split for no reason the reader can see.
- A setting for the two numbers. Nobody has asked to change them.

## Consequences

A focused day reads as a few lines, and the writing stands out. The
names of quick tasks now take one tap to see.

When a fourth quick tick lands while you look at three, those three rows
become one line. The page gets shorter at that moment.

A run you closed with fewer than 4 rows left still reads as one line
until you leave. Closing a long run near the end of the page can move
its line down the screen. The page is then too short to keep its place.
