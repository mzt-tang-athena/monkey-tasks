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
to its new end. That holds while the line you wrote still saves. A tap
on a run while you write first ends the writing line. A tap on the
page's header does the same.

**What the page has drawn stays until you leave the Journal.** The page
remembers each group of ticks as a stretch of the day, not as a list of
tasks. Its shape is `Fold { key, state, from, to }`, with the two ends in
minutes. Its state is `loose`, `closed` or `open`. A loose stretch draws
each tick on its own line. The rule above sets the state once, when the
page first draws the stretch. After that, only a tap changes it, and
only between closed and open.

A tick belongs to the stretch its time falls in. The stretch keeps its
state through an untick, a second tick of one task and a tick that syncs
in. A fourth quick tick beside three loose ones is a fourth loose line.
A new tick that joins a closed run changes its count and leaves it
closed.

- A tick within 30 minutes of one the stretch still draws widens it
- Two stretches never merge, so a tick between them joins the first
- A block that lands inside a stretch splits it in two
- Both parts keep the state, and the first keeps the focus
- The page remembers a stretch with no ticks left, and draws nothing
- Four new ticks that arrive at once, near no stretch, fold at once

**To leave is to move to another tab or page of the app.** The next visit
starts fresh: the rule folds every run again. The page also starts fresh
at midnight, when it turns to the new day, and when the app starts. These
do not count as leaving:

- The phone's home screen or another app, and the way back
- A locked phone, or a browser tab behind another one
- The task sheet that opens over the page

**The edges.** A page holds one day, so a run stops at midnight. Ticks
that share a minute join. A tick with no time never joins a run with
times. The same rule holds on an earlier day that an unsaved line keeps
on the page.

**The line's target is 44 pt tall.** The text takes one ruled line of
28 pt. The target runs 16 pt into the blank rule below it, and the blank
rule lets the tap through. A page that ends on a tick keeps that blank
rule, also while you write on a line above it. Opening "Done today" adds
a blank rule under its line, so the target never covers the first row.

**"Done today" stays a heading when it folds.** On the web the heading
holds the button. Android's screen reader stops only on a node it can
focus, so there the button itself is the heading.

We rejected these options:

- Keeping a run open between visits, as Completed does on Lists. A run
  grows while you work, so the long list would be back on your return.
- Applying the rule at once to a drawn line. An untick would then close
  the run, or drop its line, under the reader's finger.
- Remembering a run by the ids of its tasks. Ticks that joined after the
  tap were not in the list. An untick of the first ones closed the run.
- Folding three loose ticks when a fourth lands while you look. An
  earlier round did this, to fold a Journal left open on a desktop. It
  took three rows from under the pointer, and the keyboard focus with
  them.
- Adding a line above loose ticks once there are four, so a tap could
  fold them at once. The rows would move down by two ruled lines.
- Folding by the hour or by time of day. A run that crosses the hour
  would split for no reason the reader can see.
- A setting for the two numbers. Nobody has asked to change them.

## Consequences

A focused day reads as a few lines, and the writing stands out. The
names of quick tasks now take one tap to see.

A Journal left open all day keeps what it has drawn all day. Ticks that
arrive one by one then stay a long list until you visit another tab.
That list has no line to tap in the meantime. The same holds for the rows
a cold start draws from its cache, before the fresh ones arrive.

A page that sits at its end still follows its end, as it did before this
ADR. A new tick then slides the rows up by two ruled lines. A page that
is shorter than the screen, or scrolled up, holds still.

A line with fewer than 4 rows left still reads as one line until you
leave. Closing a long run near the end of the page can move its line down
the screen. The page is then too short to keep its place.
