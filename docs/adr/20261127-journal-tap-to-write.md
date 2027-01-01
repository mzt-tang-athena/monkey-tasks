# The Journal tab: tap the page to write

- **Status:** accepted
- **Date:** 2026-11-27

## Context

Today a journal entry takes three steps. Add opens a sheet. You type,
then Send writes one block, stamped with the minute you sent it. A Food
chip turns each line into `Ate: ... #food`. The app only appends, so a
typo gets fixed in Obsidian (ADR 20261112-journal-format).

On 2026-11-26 the operator asked for a page you write on directly. A
tap on the page raises the keyboard, and the bottom line waits with a
time on its left. Add gets a new job on this tab. On 2026-11-27 they
added two asks. Done tasks show on the page as a log. Typing `@` finds
a reference. We settled the design with the operator that day, from
frames at phone width. Ticket `20261126-journal-tap-to-write` holds
the request.

The block format does not change. A block is still one `HH:MM` line
with `- ` bullets under it.

## Decision

**Tap to write.** A tap on the blank rules below the last block raises
the keyboard. The caret sits on a new bottom line. The first empty rule
shows a faint "Tap to write" hint. On a day with no blocks, that hint
replaces "Nothing written yet today."

**One time per writing session.** The rail shows the live clock in the
accent color until you type. Your first keystroke fixes the time.
Return adds a bullet under the same time. A tap with no typing writes
nothing.

**The keyboard going down ends the session.** Back, a tap outside the
page, or a tab switch all end it. You never press Send. Each Return
saves its line, and the keyboard going down saves the rest. A crash
loses one line at most. The next tap starts a new time.

```mermaid
stateDiagram-v2
    Reading --> Waiting: tap the blank rules
    Waiting --> Reading: keyboard down, nothing typed
    Waiting --> Writing: first keystroke fixes the time
    Writing --> Writing: Return saves the line
    Writing --> Reading: keyboard down saves the rest
```

**Tap an older line to edit it.** The caret lands where you tapped.
Empty a line and leave it to delete that bullet. A block that loses its
last bullet loses its time line too. Return inside an older line adds a
bullet to that block, and the block keeps its time.

**The app now rewrites lines.** It changes only the lines you touched
and keeps every other byte. The task writes already work this way. If
Obsidian changed the note since the app read it, the write stops. The
page reads the note again, and your text stays for a retry.

**`@` finds a reference.** Type `@oat` and a list of `References/`
notes shows above the keyboard. It reuses the reference search that
ships today, so it matches names and ingredients, and it shows five
at most. A pick replaces `@oat` with `[[oatmeal]]`. With no
match, the text stays as typed. The list never creates a note. A tap
on a link still opens the reference sheet.

**Food comes from the reference.** A line that links a food reference is
food. You type no marker. On save the app adds `#food` to the line when
the line lacks it, so Obsidian search finds it too. The parser and the
header count still read `#food`. A line with no food link is not food,
so "a banana" counts only once a banana note exists. The food check runs
at save time. Changing a reference later leaves old lines as they are.

Which property marks a food reference is still open. We first wrote
`types` holding `[[foods]]`, but no note in the vault has it. On
2026-11-30 the vault held 14 references: 13 recipes and 1 book. Each
recipe has `types` holding `[[recipes]]` and a `food types` field,
though oatmeal's field is empty. A plain food such as a banana is not a
recipe, so the two candidates differ. The operator picks one before the
`@` build.

`Ate:` goes away for new lines. Old lines keep their `Ate` label, and
their `#food` still counts.

**Add on this tab opens the `@` list.** The Food chip goes away with
the sheet. Add starts a new session with `@` already typed, so the
reference list shows at once. While you type, the keyboard covers Add,
so you type `@` yourself.

**Done tasks show on the page, read live.** The page reads today's
ticked tasks from their notes. It writes nothing into the daily note. A
task ticked in the app saves the time in `completed`, so it sits in
the timeline at that time. It shows muted, with a check. A task ticked
in Obsidian may hold only a date. Those sit in one "Done today" group
under the day's title. A tap on a done task opens it in the task
editor. An untick removes it from the page.

**Smaller choices, made without the operator.** A session that runs
past midnight stays in the day it started. A tap on a blank rule while
you write moves the caret to the bottom line. A bare `@` lists
references in name order, five at most, before you type a letter. The `@`
that Add types counts as no typing. The time waits for the first letter
after it. A session holding only that `@` writes nothing.

We rejected these options:

- A time on every line. It fills the rail and splits one thought into
  many blocks.
- Merging a tap into the last block within five minutes. Nobody
  sees the rule, so the page is hard to predict.
- A Done button with a draft. It adds a tap, and drafts that never
  land get lost.
- A long-press menu to edit. It hides a common action.
- Keeping the app add-only. A typo still means a trip to Obsidian.
- The bar riding above the keyboard. It costs a row of writing space.
- An Ate pill on the current line. That adds a control to learn.
- `@food` as the food marker. Obsidian does not index `@`, so its tag
  search and Bases would miss it.
- A typed `#food` as well as the reference. The operator wants one
  rule: food is what links a food note.
- Writing done tasks into the daily note as `- [x]` lines. A copy goes
  stale when you untick a task.

## Consequences

Writing takes one tap. A typo gets fixed where it sits. The block
format stays the same, so old notes and Obsidian need no change. Food
gets logged by linking what you ate, which also builds the links a
later calorie count needs.

The app now rewrites a journal note, not just appends to it. A bug can
damage a note. The line rules need tests for every edit, and the
change check guards each write. A keyboard closed by accident saves a
half-written line. You fix it with a tap.

Food without a reference note is not counted. Logging a new food means
making its note first, in Obsidian for now. The Journal now reads task
notes, so it no longer stands apart from the task store. The done log
shows only in the app, because the daily note holds no copy.

This supersedes parts of ADR 20261112-journal-format. The composer
sheet, the Food chip, the `Ate:` prefix and the add-only rule go. The
journal also stops standing apart from task state. That record
carries an amendment pointing here. One point stays open: the
property that marks a food reference.

## Amendment, 2026-12-03: what marks a food reference

The operator picked. A reference is food when either holds:

- its `types` holds `[[recipes]]`, or
- it has a `food types` field, even an empty one.

All 13 recipes count today, oatmeal included. A plain food, such as
a banana, counts once its note has a `food types` line. A book has
neither, so it never counts. The alternatives were recipes only, or
the field only. Each alone would miss a case, so either one counts.

## Amendment, 2026-12-04: a link's case

A `types` link matches `[[recipes]]` whatever its case, as Obsidian
resolves links. `[[Recipes]]` and `[[RECIPES]]` count.

## Amendment, 2026-12-07: the page reads the task store

The page reads today's ticks from the task store, not from a query of
its own. The store already holds every work note. Its cache moves in
the same frame as a tick or an untick. An untick then clears the row at
once. No daily note write follows, and no second vault read runs.

A query of its own would scan the same folders again. The two reads
could then disagree. A row ticked in the app would leave the Lists tab
before it left the page. The journal's note read keeps its own query,
because the note is not task state. The done log is.

The page shows the kinds a tick completes: a task and a quest. A deed
ends with a status. Its `completed` is a sidecar to that status, so the
Board owns it. A series never carries `completed`.

A half-done folder move can leave two rows for one note. The log keeps
one row per name and tick. Each row sits by its `completed` time, never
by the note's name. A recurring note can carry another day in its name.

## Amendment, 2026-12-07: the note's order, and a log held still

The page keeps the blocks in the note's order. It no longer sorts them
by time. A block added late in Obsidian stays where the note has it, as
it does on main. A tick sits after the last block whose time is at or
before the tick. A tick before every block leads the page. Block
ordinals and write targets do not change.

The alternative was a full sort by time. It moved a late `7:30` block to
the top of the page, away from the file. A page that disagrees with its
note is the worse surprise.

The "Done today" group has no blank rule under its label or between its
rows. Its label and rows sit on adjacent rules, as a block's time and
lines do. One blank rule separates it from the blocks.

The task store can land after the note on a big vault. The log would
then join the page above an open line and push it down the screen.
While a line is open, the page holds the log it had. The new log joins
when the session ends. The alternative was to wait for the store before
showing the page. That blocks writing behind a scan of every note.

## Amendment, 2026-12-07: a done row's reach, and the line under a tick

A done row is one ruled line, 28 pt tall. The app's floor for a press
is 44 pt. A row reaches 44 by 8 pt of `hitSlop` above and below its
box, but only into a blank rule. A tick in the timeline has a blank rule
on both sides, so it reaches 44.

The rows of the "Done today" group sit on adjacent rules, 28 pt apart.
No layout gives each of them 44 pt without overlapping a neighbour.
A shared edge stays flush, and each row keeps its own 28 pt. The group's
first row reaches 8 pt up into the label. Its last row reaches 8 pt
down into the blank rule. A lone row in the group reaches 44. A middle
row reaches 28. That clears the 24 pt floor in WCAG 2.5.8.

The alternatives were a blank rule between the group's rows, and one
tall row of 44. The first undoes the packed group. The second breaks the
page's rule grid.

React Native Web ignores `hitSlop`, so the web gate checks the box. The
device journey proves the reach with taps. A tap just inside the reach
opens the task, and a tap just outside opens nothing.

A line written under the page starts a new block, whatever sits above
it. When a tick ends the page, the line sits one blank rule below it,
as blocks sit apart. Without that rule the new line read as part of the
tick. A day with only "Done today" gets the same rule.

## Amendment, 2026-12-07: while a line is open, nothing above it moves

The first Return of a new line lands a block at the end of the note.
Placed by the note's order, that block can fall before the ticks above
the line. The line then jumped up past them under the thumb. The blank
rule under a tick that ended the page also went. The page no longer
ended on a tick.

The rule is now stronger. While a line is open, nothing above it moves.
The page keeps the order it had when the line opened. A block the
session writes joins at the end, where its line opened, whatever time
it carries. The page takes the note's real order once the line closes.
Rows may move then, because no thumb is on a field.

A tick or the "Done today" group never touches the line. A blank rule
sits between them, on both sides, for a new line and for an old block.
That also keeps a tick's 8 pt reach off the line beside it.

One alternative was to hold only the gap. It fixes one case and leaves
the line jumping past the ticks. The other was to place the new block by
its time while the line is open. That is the jump itself. The pick costs
a page that shows the note's order a moment late.

## Amendment, 2026-12-08: the page follows its blocks, and the field keeps its lines

The kept order counted the blocks the note held when the line opened.
That number breaks the moment another app adds a block above. Every
place moves down one, and the line jumps to the end past a tick and its
blank rule. The kept order now follows the block itself.

A block is the one with the same lines, so a save that edits it still
finds it. A block another app edits reads differently, so the blocks
left between two found ones pair by their time. Anything new joins the
end with the line's own block.

The field follows its block the same way. A tap on an old line then
keeps the field where the operator put it.

A save that merges a line into the open block no longer rebuilds the
field from the block's bullets. That rebuild dropped a blank line
Return made and left the caret on the wrong line. A key then landed in
the line Obsidian wrote.

The field now takes the note's line after the field line it follows.
It keeps its blank lines, and it carries the caret with its own line.

A bullet the field shows in another shape still counts as that same
bullet. The note's `- - x` shows as `- x`. A save that adds a line beside
it keeps `- - x` byte for byte. Without that, the save rewrote the
bullet and doubled its marker.

Two alternatives lost. One kept the count and the jump. The other
rebuilt the field from the bullets and lost the blank line. Each loses
the operator's place under the thumb. The ticket counts that as the
worse fault. The pick lets the field hold a blank line the note does
not. A Return mid-block already makes one.

A key is never read as a delete of a line the field never held. The
field reports its key against the text it holds. The app's copy can
hold a line another app merged. When that run is not in the field's
text, the key reads as the key itself, at the app's caret. A delete
whose run the app's text no longer holds reads the same way. Another
app took that line first, so the key has nothing left to do.

The field's own caret report is the signal that it holds the text the
app wrote. The app writes a merged text into the field. Android sends
no change event for that write. It reports a caret in the new text
instead.

From that report the app takes the written text as the field's own
text. A delete after it then belongs to the operator.

Before the report, one frame at most, a key that comes back against the
older text keeps the rule above. It reads as the key itself, and the
merged line stays.

One case remains in that frame. A delete of a merged line can land
before the field's report. That key reads as the key itself, so the
line stays until the next key. The window is one frame, and no line
goes missing in it.

The alternative was the smaller run alone. It turns a Return into the
merged line's delete whenever the runs are one character. It does so
for the whole session, and each try adds a blank line. That is the fast
key this ticket set out to fix.

## Amendment, 2026-12-08: the field holds only the session's lines

The field no longer takes a line another app wrote. The app cannot know
whether a write reached a focused field. React Native sends no change
event for a write, and a refused write reports nothing. The caret
reports do not say which text the field holds either.
Every patch that guessed lost a line another way. The shapes were a
size tie, a stale key, a foreign select and a late echo.

Now the field holds only the session's lines. A line another app
writes shows as a read-only row beside the field. The save merges the
session's changes into the note at the note's level.

A tap on that row opens the block, as a tap on any old line does. The
operator then edits the line where it sits.

The base a save merges from is always the field's own lines. A save
then never reads another app's line as deleted. A delete on a line the
field shows always works in the steady state. The field never holds a
line the operator did not see.

The field and the page now hold one text, so the editor keeps one copy.
A key still in flight when a tap or a pick writes the field reports
against the older text. The editor reads it there only when that run
is smaller than the run against the app's text. On a tie it reads as
the app's key. Two shapes then go wrong.

A tap writes `a\nb` over `a`, and the operator presses Return. The
Return reads as a delete of `b`. The line goes and the new line never
starts. The editor drops a delete whose run is not at the app's caret.
A reviewer's fuzz of every event order swallowed 603 keys in 20,000
rounds of in-flight deletes. The window is one frame. A key lands in
it only when a tap or a pick writes in the same frame.
`20261208-journal-keys-in-flight-of-a-write` holds the shapes and the
fuzz plan.

One case keeps the old rule. Another app edits a line inside the
field. The save stops and keeps the operator's text, as the changelog
says. The retry merges both lines: the operator's line takes the edit,
and the other app's line stays. The other app's version shows as a
row until then.

The rejected model wrote the other app's text into the field. It needs
the app to know when the field holds that text. Android has no such
signal. RN's event count is not exact either: a write is a
fire-and-forget native command. A refused write reports nothing.

## Amendment, 2026-12-11: the page lands at its end, and only a written line follows

Opening the app and tapping Journal at once showed a page that laid
out, then moved. The task store's done log landed after the first
layout. Every growth after that first one slid the page to its end. On
the web at 360 by 640 the page grew 140 px and slid that far over about
210 ms. The slide animated with reduced motion on.

The page now holds still until a line is open. A content growth lands
the page at its end in one frame, with no scroll animation. A line the
reader writes follows its end as before, because the writing flow wants
the new block in view. The system's motion setting decides whether that
follow animates; reduced motion makes it a jump. The page also reads
that setting before the keyboard scrolls a line clear of itself.

The rule lives in `growthScroll`, so a test reads it without a render.
An untouched page is not a page the reader is reading: nothing on it
should move on its own.

Rejected alternatives:

- Keep the slide and only gate it on reduced motion. The page still
  slides for everyone else, and a page's own first frames are not an
  interaction.
- Keep a nudge for a tick or a refresh that lands while the reader
  rests at the end. A reader at the end is not asking for motion, and
  the row that arrives is above them either way.
- Anchor the layout so the page never scrolls. The scroller has one
  offset, and a page longer than its view must sit at its end somehow.

The page still follows only while the reader is at its end. A read that
landed behind a reader who scrolled up never moves them. The log held
under an open line stays put.

## Amendment, 2026-12-21: a key in flight, a failed save, a deleted line

Ticket `20261208-journal-keys-in-flight-of-a-write` closes the three
gaps the 2026-12-08 amendment left.

**The window of a write.** A write opens a window. It lasts until the
field reports the caret the write put there, or 250 ms, whichever
comes first. A key in the window may still come from the older text.

In the window, a tie reads as the key in flight. A plain key against
the older text does too: one that only inserts or only deletes. Out of
the window, the smaller run decides. A tie there reads as a key on the
shown text, as before. The field's report of the caret is the signal
the 2026-12-08 amendment named. The clock covers a write that kept the
caret in place, since then no report comes.

**A key in flight only inserts.** Its text goes to the app's caret, as
before. A key in flight that deletes does nothing. That includes a
replace, as autocorrect makes. The text it named has gone, or the app
wrote new text in its place. A Return in flight adds its line. A
delete in flight never takes a line the app wrote. Before, a delete
that missed the caret dropped the whole key, typing and all.

The field holds the text it reported until it takes the app's reply.
An echo of that reply no longer ends that state. A second key in
flight then reads against the right text.

The alternative held the key until the field reports its text. React
Native has no such report. The pick has costs. A key on the new text
before the field reports its caret, within 250 ms, reads as in
flight. A key in flight that JS handles more than 250 ms late reads as
a key on the shown text. One that lands after a report from the older
text that hits the app's caret does the same. Each needs a tie or a plain
key, on a block of near-same text, in one frame.

**A failed save keeps its session.** A tap or a close can move the
page on while a save runs. When that save fails, its session waits
beside the open one with its text. The toast's retry saves it first,
then the open one. The next save that lands saves it too, since the
vault takes writes again.

The alternative held the tap until the save settled. That costs a
round trip on every tap. The block the tap named can also move under
the rollback.

**A deleted line leaves the field.** Another app can delete a line of
the open block. When the session changed nothing since its last save,
the field drops that line. A session with a save in flight, or a
failed one, never counts as unchanged. Its note can show a rollback,
and the rollback lacks the line just typed. The write takes the same
path as a tap, so a key in flight of it reads as above.

A session with typing keeps the line on screen until it closes. Its
save keeps the note's delete, as `format.test.ts` pins. A rebuild of a
field that holds typing would write under the caret mid-word.

## Amendment, 2026-12-21: two bullets that read alike

Ticket `20261208-journal-duplicate-bullet-bytes` closes the byte case
the 2026-12-08 amendment left.

A block can hold `- x` and `- - x`. The field shows `x` and `- x`. A
save matched lines only once each dropped its `- `, so both read `x`.
Deleting one line then wrote the other's bytes.

A save now runs from field line to field line. The session keeps the
field's line for each bullet as of the last save. The steps from those
lines to the field now name which bullets stay. Only the new lines go
by their text, and a typed `- ` on them still drops.

The note's text alone cannot do this. A typed `- x` is the bullet `x`,
yet it reads the same as the note's `- - x`. The rows beside the field
count each line the same way, so another app's `- - x` still shows.

The steps keep as many lines as before. Among those, a line keeps the
one with its own text first. The alternative matched the field to the
note's bullets after each save. A typed `- x` then took the place of a
`- - x`, and a later delete took the wrong bullet.

Two field lines with the same text stay one case the save cannot split.
A delete of either one leaves the same text, so it may take either
bullet. The field holds only its text.

## Amendment, 2026-12-24: a changed bullet keeps its frame

Ticket `20261221-note-round-trip-keeps-bytes` adds property tests
that generate notes and edits. They found three ways a save changed
bytes it should have kept.

- A line added under a last line with no break joined that line.
- A kept line took the ending of the line after it when that line went.
- A changed bullet lost its indent and trailing spaces.

A save now writes whole lines. A kept line keeps its own ending, and a
new line takes the note's. A note with no final break keeps none. A
changed line takes the indent, marker and trailing spaces of the line
it replaces. A nested line stays nested. In a run of deleted and
typed lines, the first typed line replaces the first deleted one.

A merge also finds a base line that another app saved in the other
Unicode form, NFC or NFD. Before, it missed that line, so a delete of
it never landed and a change of it kept both lines.

## Amendment, 2026-12-25: a block edit names its block by an address

Ticket `20261221-journal-blocks-get-a-stable-address` changes how a
save finds the block it edits.

A save named its block by its place and its time. A block another app
adds above moves every place down one. Two blocks can share a minute.
The rule that a changed note stops the save hid both. Ticket
`20261221-one-note-edit-primitive` lets an outside change through, and
the place would then edit the wrong block.

**The address.** A block edit now carries the page's blocks: the
block, the blocks above it and the blocks below it. Each holds its
time and its lines. The note gains no text.

**The contract.** A save edits its block when the note holds it byte
for byte. It also does when one outside edit explains the note.
Otherwise the save is stale.

**Finding the block.** The save reads the current note and compares
its blocks with the page's. Blocks compare in NFC. A line another app
re-saved in NFD reads the same.

- A block whose exact text the page and the note each hold once is the
  block. No edit elsewhere moves it.
- Otherwise the save looks for one outside edit that turns the page
  into the note. That edit changes, adds, deletes or moves one block.
- A changed block counts only when one line or its time differs. The
  other app added, dropped, rewrote or moved one line.
- Every such reading must put the block in the same place. Readings
  that disagree, or none at all, make the save stale.

A stale save writes nothing. The open line keeps the typed text and
the toast offers a retry. The page reads the note again. A line closed
with nothing typed writes nothing and raises no toast. A food tag the
save added does not count as typed. Only a tap on retry saves a line
whose block is still lost, as a new block at its time. The block's old
lines then show twice. A retry saves only the lines whose save failed,
never the line that happens to be open.

**Why one edit.** Two outside edits can make the same note as one
different edit. Another app can delete the block and add one that
shares a line. That note reads the same as an edit of the block. No
rule that sees only the page and the note can tell them apart. The
round-3 review found 35 wrong-block writes at head `60d701c6`, all
from histories of two or more edits. Its attack found none from a
single edit. One edit is where the page and the note still name one
answer.

The page order (2026-12-08) keeps its own pairing by time and shared
lines. It places rows and writes nothing. An open line holds the
address of the block it opened on. Each page read moves that address
onto the block the read finds. A line then follows a run of outside
edits one read at a time. Each save moves the address onto the text
it wrote.

**What it costs.** More saves stop. A block another app rewrote by
two lines stops the save. One outside read that brings two edits
stops it too, even when a reader could tell. When another app adds a copy of
the block, the save stops if either copy fits. When it removes one of
two copies, the save stops too.

We rejected these options:

- Place and time. A block another app adds above moves the place.
- An Obsidian block id, such as `^a1b2`, on each time line. Exact, but
  it adds markup the operator does not want, and Obsidian shows it.
- Time and rank among the blocks at that time. A block at the same
  time added above moves the rank.
- Lines alone. A block another app edited no longer matches, so the
  merge of its lines never runs.
- The page's whole text and a line diff. That finds lines, not blocks,
  and a time line can move from one block to another.
- The nearest rewrite, at head `60d701c6`. A save followed a changed
  block when no other block read as near. Two outside edits could make
  a stranger nearer, and the save wrote into it.

## Amendment, 2026-12-26: a line keeps its day

Ticket `20261226-a-retry-keeps-its-day` makes the midnight rule above
hold. A session that runs past midnight stays in the day it started.
The code never stored that day. Each save took the day the page showed
at that moment. A line that failed at 23:58 then landed in the next
day's note, on Retry or on a close.

**The day is part of the line.** The first keystroke of a new line
fixes its day and its time, from one read of the clock. An old line
takes the day of the page you tapped it on. Every later save reads and
writes that day's note. A flight or a clock change moves nothing. A line
opened before midnight and typed after it belongs to the new day.

**The page follows the open line.** The page shows today, unless a line
from another day is open. That page stays until the line closes, so
midnight never takes a field from under a thumb.

**A failed close never holds the new day back.** A close that fails on a
day that has passed lets the page move on. The line waits with its
text, and the toast names its day. A line whose close failed before
midnight closes once more as the day turns. A line typed on since then
stays open.

**Every save goes through one queue.** That covers Return, a close, Add,
a tap on another line, Retry and the day turn. One write runs at a time.
A save that waits its turn reads the note again first, and so does a
line whose last save failed. The cache can hold text that never reached
the file, and a plan on it takes that text for saved. A save on an idle
queue plans on the page. The write reads the file again and stops if it
changed.

**An unsaved line has one session.** The queue writes the text as it
stands when the turn comes, so it never drops newer keys. A tap on a
line that is not saved yet opens that same session again. A second
session for one line could write it twice.

**A failed save remembers what it wrote.** A write can land and still
report an error. The next save looks for that text in the note and adds
only what is newer.

**The toast shows while a line waits.** It names the day of the last
failure and every other day that waits, except today. A tap elsewhere on
the page hides it only when the failed line is the open one. Dismiss
hides it until a write fails again.

A close also keeps keys typed while its save runs. Before, the field
closed over them when the save landed.

We rejected these options:

- A queue for failed lines only. A second Return still wrote outside it,
  and the next save planned on text that had not reached the file.
- Closing the open line at midnight. The keys after it would go nowhere.
- Keeping the note of a waiting line in step in the background. The
  cached text can still hold a line that failed. A retry planned on it
  takes that line for saved.
- Putting the day in the block address. A new line has no address yet,
  and new lines are the ones that moved.

## Amendment, 2026-12-27: a waiting line stays in sight

An unsaved line now outlives the app. ADR
`20261227-a-journal-line-is-kept-until-it-lands` holds that decision.
Two more rules change here.

**The page draws the lines that wait.** Before, a line you left while an
earlier save ran vanished until its turn came. The page now draws each
waiting line of its day on top of the note. The cached note still holds
only what the file holds, so no save plans on a drawn line. A tap on a
drawn line opens that same session.

**The old block decides first.** Retry skipped a failed deletion when
another app added a block that read like its result. A failed edit now
counts as not landed while the note holds its old block byte for byte.
The app also reads the note right after a save fails. The session keeps
the answer, so a later change by another app cannot blur it. A deletion
counts as saved when that read finds the block and its lines gone. A
save that refused to write proves nothing, and a second read must agree
first. That read leaves the page alone. A resend waits when the app cannot read a
page that shows the landing.

**A deletion follows four exact rules.** The app cannot see who changed
a line, or which line replaced it, so it never guesses. It compares only
what it knows exactly.

1. The block equals what the deletion would leave: done, and nothing shows.
2. The exact line still stands in its block: it waits, with its toast.
3. Anything else: the wait ends, and one toast asks for a look.
4. The operator edits that block again: the wait ends in silence.

The same rules hold for one line of a block and for the whole block.
Rule 1 also covers a block that equals the app's own last write. A field
that holds as many lines as before counts as an edit.

The toast of rule 2 offers Retry while the app can find the block. If
not, it names the line and asks the operator to delete it by hand.
Dismiss ends that wait, unless the field holds text typed since.

That request must never point at a line the operator kept. The toast
gives no time. One copy anywhere else in the note thus puts the line in
doubt. The app makes the request only when each of these holds. If one
fails, rule 3 applies.

- No other copy stood in the note the app last read, at any time of day.
- The note holds no more copies than the app last saw in that block.
- Only one block at that time changed, and the others all still stand.

One gap stays. Another app can delete the line and write the same words
into its block between two reads. The note then reads as if the line
never went.

The toast of rule 3 names only the line the operator deleted. It never
names another line or another device. It offers no Retry, and the app
keeps nothing.

The app finds the block by its address. When that fails, it takes the
blocks at the same time that the page did not show. A line that moved to
another time thus falls under rule 3. One case stays silent. Another app
moves the block to a new time and also rewords the line.

**The note ends a wait without a tap.** The app works the toast out
again after each read. It stores what the operator asked for, never the
answer. The wait ends when the note holds that change, whoever wrote it.
One read can catch a half-written note, and a second read must
agree first. A note that reads as empty ends no deletion, unless the
deleted block was the whole note. An open field that a close left empty
closes when its wait ends.

The app remembers one more fact, the block that last held the line.
Another app can add a line to that block during the wait. Rule 1 needs
that line to know what the deletion would leave. Rule 4 needs the block
to know that the operator edits the same one.

**Text typed back can be a change.** An edit can land unseen, and
another app can then change it. Retry writes the old text again when the
operator typed it back.

**The screen cuts only the quoted lines.** The toast gives each line it
names one row. The screen cuts it at the width the letters take. The
words around it show in full. A limit by characters hid the end of the
question behind emoji, wide capitals and Japanese.

## Amendment, 2027-01-01: quick ticks fold into one line

A run of 4 or more quick ticks now shows as one line, and "Done today"
folds at 4. ADR `20270101-quick-ticks-fold-in-the-journal` holds the
rule. The rows of an open run keep their look, place and reach.
