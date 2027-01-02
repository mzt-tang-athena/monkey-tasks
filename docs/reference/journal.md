# Journal

How the Journal tab reads and writes the daily note.

## Pieces

`features/journal` shows today's daily note as a ruled page you write
on. It reads `Journal/Daily/YYYY-MM-DD.md`, and a tap on the blank rules
opens a bottom line. It rewrites only the lines you touched. It also
logs today's ticked tasks, read live from the task store (ADR
`20261127-journal-tap-to-write`).

| Piece | Holds |
|---|---|
| `journal-screen.tsx` | The day's query, its ticks from the task store, the page, the header, the Add button and the short messages. It reports a failed line to `lib/unsaved`. |
| `components/block-editor.tsx` | The session's field: one multiline input on the ruled line, with its time. |
| `components/journal-header.tsx` | The month and today's food count. The seat for later stats. |
| `components/journal-heading.tsx` | The day's serif title and its accent rule, at the top of the page. |
| `components/journal-paper.tsx` | The ruled page, the blocks, today's ticks, the session's place and the tap target. |
| `components/entry-row.tsx` | One ruled line of a block, which opens its block on a tap. |
| `components/done-row.tsx` | One task ticked today: muted, with a check. A tap opens the task editor. |
| `components/fold-line.tsx` | The one line of a folded run, and the head of an open one. |
| `components/reference-sheet.tsx` | A read-only look at `References/<name>.md`. |
| `hooks/use-journal-writing.ts` | The session, the day on the page, the saves, the kept lines, the retarget and the failure's words. |
| `hooks/use-clock.ts` | The local clock, ticking on the minute for a new line. |
| `hooks/use-folds.ts` | The ticks the page has drawn loose or folded since you came to the Journal. |
| `lib/labels.ts` | The date, the food stat name and the failure words. |

## The note

`lib/journal/format.ts` holds the note grammar and the edit plan. Both
are pure functions. A block is a time line with bullets under it.
`planEdit` appends a block or rewrites one by place and time. It keeps
every untouched line's bytes and line ending. A changed bullet keeps its
indent, marker and trailing spaces. A note with no final line break
keeps none. A block that loses its last bullet loses its time line.
`round-trip.test.ts` checks these rules on generated notes.

`lib/journal/writing.ts` holds the session: where its text goes and
the bullets it started from. `lib/journal/daily-note.ts` is the
only file that reads and writes the note. A read never creates. The
first line makes the folders and the note. The note gets no frontmatter
and no embed. A save reads the note whole. It writes only when the file
still matches the page. Otherwise the write stops. The text stays for a
retry.

## Writing

The page takes one time per writing session. The rail shows the live
clock until the first keystroke fixes it. Return saves a line, and the
keyboard going down saves the rest. A tap on an old line edits its block
in place. Emptying a line deletes it. A retry after a change in another
app merges the session's own change into the note as it now reads.

A line belongs to one day. The first keystroke fixes a new line's day
with its time. An old line takes the day of the page you tapped it on.
`EditorState` in `lib/journal/writing.ts` holds that day, and every save
of the line reads and writes that day's note. That covers Return, a
close, Retry and a save after the app returns.

When the day turns, the page shows the new day. An open line with typing
holds its page until it closes. A close can fail on a day that has
passed. The line then waits beside the new page, and the toast names its
day. The lines that wait try once more as the day turns, after each save
that lands and on Retry.

Every save goes through one queue in `use-journal-writing.ts`, one write
at a time. A save that waits its turn, or whose line failed before,
reads its note first. It then plans against what the file holds. A tap
on a line that is not saved yet opens the same session again.

A save that fails reads the note back at once. The session then holds
whether that save landed. An edit whose old block still sits in the note
byte for byte did not land. A retry that wrote nothing keeps what the
last try knew.

`standingOf` in `lib/journal/writing.ts` compares a line with the note.
It says one of four things.

| Standing | Meaning | What follows |
|---|---|---|
| `done` | The note holds what the operator asked for, or no longer holds the deleted line. | The wait ends. |
| `undeleted` | The note still holds a deleted line, and no other line reads like it. | The toast names it. |
| `unsure` | The note may hold the change, or may be missing. | The line waits for Retry. |
| `unsaved` | The note does not hold the change. | A save or Retry writes it. |

`erasedIn` applies the four rules for a deletion in ADR
`20261127-journal-tap-to-write`. It gives the deleted lines that still
stand, the block that holds them and the lines to check. The hook asks
it as a save ends, and one toast asks for a look at those lines. The
toast has no Retry, and it shows before any line that waits.

The hook asks again after each read of a waiting line's day, and stores
no answer. Those reads come on resume, on pull to refresh and before
each resend. Each waiting day has its own read, so an earlier day
stays current. A read that says `done` reads the note once more before
the wait ends. A failed read changes nothing.

Text typed back as the block first read counts as a change once a save
of that line has failed.

`drawWaiting` in `lib/journal/writing.ts` draws the waiting lines of the
page's day on top of the note. Each drawn block names what a tap opens,
a waiting line or a block of the note. The cached note never holds a
drawn line.

## A line outlives the app

`lib/journal/kept-lines.ts` keeps each unsaved line in its own file in
the app's folder (ADR `20261227-a-journal-line-is-kept-until-it-lands`).

| Moment | The file |
|---|---|
| Each key | Holds the newest text, its day and its block. |
| Just before a save writes the note | Holds the line as if that save had failed. |
| A save fails | Holds the line with what the save tried to write. |
| The note holds the text, or the field holds none | Goes. |

On the next start the hook hands every kept line to the save queue. The
queue reads the note first, so a line that landed is not written twice.
A write that takes text out also needs `findUnchanged` in
`lib/journal/address.ts` to find the block. Without it the line waits,
and `askMessage` names the line in the toast.
When one waiting line lands, `followingOwnSave` moves the address of the
others. The app then never asks about its own save.
When that read fails, the line waits under a toast.
The tab bar mounts the Journal at once when a line waits. A line of
another day lands in its own note, and a toast names that day.

A food entry is `- Ate: ... #food` inside a block. The `#food` tag is the
machine marker, and the `Ate:` prefix is for the eye. A fixed header
shows the month and today's food count. The day is the page's serif
title. The labels stay on the page, and the header is the seat for
calories and other numbers later. The marker is provisional (ADR
20261112-journal-format).

## Today's ticks

The page logs today's ticks. The blocks stay in the note's order. A tick
with a time sits after the last block at or before that time. A tick
with a date alone sits in a "Done today" group under the day's title.
The group's label and rows sit on adjacent rules, as a block's time and
lines do. The `completed` value places a row, never the note name. A
recurring note can carry another day in its name. A tap on a row opens
the task editor, and an untick removes the row. The daily note holds no
copy.

A tick or the group never touches the line to write. One blank rule
sits between them, as blocks sit apart. A line below the log starts a
new block, and a tick's touch area runs 8 pt past its box.

While a line is open, nothing above it moves. The page keeps the order
it had when the line opened. A block the session writes stays at the
end, where its line opened. Its time may fall before a tick. The page
takes the note's real order once the line closes, because no thumb is
on a field then.

`lib/journal/done.ts` holds the log, the timeline and the kept order as
pure functions. A tick counts for a task or a quest. A deed ends with a
status, so the Board owns it, and a series never carries `completed`.
One row per name and tick hides a note that a half-done folder move left
in two places.

### Quick ticks fold

`lib/journal/fold.ts` folds the log as the page draws it (ADR
`20270101-quick-ticks-fold-in-the-journal`). `FOLD_AT` and
`FOLD_GAP_MINUTES` hold its two numbers.

| Ticks | The page shows |
|---|---|
| 4 or more on your arrival, each within 30 minutes of the one before | One line: the first time, then "7 done by 14:41" |
| Fewer, a wider gap, or a block between them | Each tick on its own line |
| 4 or more with a date alone | "Done today" with its count |

A tap on the line opens the run under it, and another tap closes it. The
open rows look and act as any done row. A tap on the line closes an open
writing line first. The page does not scroll when a run opens, also while
that line still saves (`lib/follow.ts`). The tap takes the focus off the
line at once. Android would otherwise scroll its caret back into view.

`hooks/use-folds.ts` remembers each group of ticks the page has drawn.
Each is a `Fold { key, state, from, to }`, a stretch of the day in
minutes.
The state is `loose`, `closed` or `open`. A tick belongs to the stretch
its time falls in. An untick, a second tick and a tick that syncs in
leave the state alone. A line stays below 4 rows, and loose ticks stay
loose above 3. Two stretches never merge. A block that lands inside one
splits it, and both parts keep the state. The page forgets all this when
you move to another tab or page. Each visit then applies the rule afresh.

Rows under a line you write stay mounted when that line closes. A press
on one of them ends the line and still counts.

The line to write never opens a run. A tap on the blank rules opens it
one blank rule under the folded line. A tap on a block above edits that
block.

The button names the count and carries `aria-expanded`. On Android the
shared press adds the Expand or Collapse action, and it presses the
button. Its target is 44 pt tall: the ruled line, and 16 pt of the blank
rule below. A page that ends on a tick keeps that blank rule while a line
above is open. The target then stays whole, and the page holds still.
"Done today" stays a heading when it folds.

### Where the log comes from

The page reads the task store, not a query of its own. An untick clears
the row in the same frame. A big vault can land the store after the
note. The page holds the log still while a line is open, and takes the
new log when the session ends. Its note read stays its own query. Its
writes share `VAULT_SCOPE` with the task writes, so the vault takes one
write at a time. They stay out of the Lists failure banner.
