# Journal

The Journal tab shows today's daily note as a ruled page you write on.
A tap on the blank rules raises the keyboard on a new bottom line under
a live clock. The first keystroke fixes the time. Return saves the line,
and the keyboard going down saves the rest. A tap on an old line edits
its block in place, and emptying a line deletes it. The page rewrites
only the lines you touched (ADR `20261127-journal-tap-to-write`). Today's
ticked tasks show on the page too, read live from the task store.

## Sub-features

- `journal-open` opens a new line on the blank rules, with the live clock.
- `journal-type` fixes the time and keeps the caret in the field.
- `journal-return` saves a line and adds the next bullet under the time.
- `journal-close` saves the rest when the keyboard goes down.
- `journal-edit` edits an old line where it sits.
- `journal-empty` deletes a line, and a block that loses its last bullet.
- `journal-changed` stops a write when another app changed the note.
- `journal-midnight` saves a line to the day you typed it on.
- `journal-reference` opens the `@` list, filters it and links a pick.
- `journal-food` tags a line that links a food reference with `#food`.
- `journal-done` shows today's ticks in the timeline and in "Done today".
- `journal-fold` folds 4 or more quick ticks into one line.
- `journal-open-task` opens a tick's task from the page.

## How to get to it (user POV)

- Tap `Journal` in the bottom bar.
- Tap the blank rules, or `Add`, to write.
- Tap a line of an old block to edit it.
- Tap a ticked task to open its task.

## Driving it with Playwright

Preconditions: a fresh page on `/`, then
`getByRole("tab", { name: "Journal" }).click()`.

- **Open.** `getByRole("button", { name: "Tap to write" }).click()`. A
  textarea labelled `journal line` takes focus, and the rail shows the
  pinned clock, `09:00`.
- **Type.** `getByLabel("journal line").pressSequentially("one")`. The
  rail keeps `09:00` and the hint `Tap to write` goes.
- **Return.** `press("Enter")`. The note holds the block after the first
  line, before `![[daily.base]]`.
- **Close.** Click the month (`October 2026`). The field goes, and the
  note holds the rest.
- **Edit.** Click an old line's text. The field holds the block's
  bullets, with the caret at the end of the tapped line.
- **Empty.** `fill("")` on an old block and leave. The block's time line
  goes too.
- **Side effect.** `noteText(page, "Journal/Daily/2026-10-26.md")` shows
  the bytes before and after. Assert every other line is identical.
- **Failure.** `failNextWrite(page, "2026-10-26.md")` before a save. A
  toast offers `retry the line`, and the field keeps the text. It follows
  the user to every tab.
- **Changed.** `putNote` the note without `returnToTab`, then save. The
  write stops with `Your note changed in another app.`, and a retry
  merges the session's line into the note as it now reads.
- **Midnight.** Move `page.clock` to 23:58, type a line and fail its
  write on the close. `page.clock.fastForward("03:00")` turns the page
  to the next day. A second failed write names the line's day in the
  toast, and a retry saves to that day's note.
- **Reference.** Click `add entry`. The field holds `@` and the list
  shows. Type `oat`, then click `insert reference oatmeal`. The field
  holds `[[oatmeal]]` and keeps focus. A save tags the line `#food`.
- **Plain line.** A line with no food link saves with no tag.
- **Done today.** `getByTestId("journal-done-today")` holds the day's
  ticks that carry a date alone, under the heading.
- **A tick.** `getByTestId("journal-done:Water the fern")` is a row. Its
  name reads `18:08 Water the fern, done`. A tick with a time sits
  after the last block at or before its `completed` clock. The blocks
  keep the note's order.
- **Open a tick.** Click the row. The task sheet opens
  (`getByRole("dialog", { name: "Task" })`) and no `journal line`
  appears. An untick in the sheet removes the row, and the daily note
  never held it.
- **A fold.** `putNote` 4 or more `Dock/` notes with `completed` times
  30 minutes apart or less, then one `returnToTab`. A tick beside rows
  already on the page stays loose until you visit another tab.
  `getByRole("button", { name: "20:30, 8 done by 21:20" })` opens and
  closes the run, and `aria-expanded` says which. A click 8 to 14 px
  below the text does the same.
- **Proof.** `app/e2e/specs/journal.spec.ts` runs in both motion modes.

## Driving it on Android

`journeys/android-journal-write.sh` runs on an emulator from
`android-launch.sh` with the vault granted. It taps the page and types
with the real keyboard up. It sends Return, then closes the keyboard. It
edits an old line and empties it. It reads the daily note after every
step, and the frames show the keyboard rising and falling.

`journeys/android-journal-done.sh` proves the done log on the device.
The sample vault holds one tick with a time and one with a date alone.
It reads the screen tree and checks the order. "Done today" sits under
the title. The 18:08 tick sits between the 16:20 and 19:52 blocks. The
run then taps a tick open and closes the sheet.

A second part loads
3000 notes into the vault. It shortens the day too. The task read then
lands after the page. It cold starts into the Journal and opens a line. It
proves the line does not move while the log arrives. The log joins once
the line closes, and its first row sits on the rule under its label.
Without the hold the line jumps down the screen. `LATE_WAIT` sets how
long the part waits for the store. It then taps just inside and just
outside each row's reach. A row opens its task from 8 pt past its box
where a blank rule lies. It stops at the edge it shares with the next
row. The web build ignores `hitSlop`, so only the device proves that. A
line opened under the last tick sits one blank rule below it. The part
saves the day's note first, and the trap restores it, so runs repeat.

A last step types at one key per 0.1 s in the line under the last tick.
It presses Return twice. After each landed save the line and the ticks
keep the same distances. An open line holds the page still. A
tap on the line's top edge stays with the line, not the tick above. The
step writes lines, so it runs after the note comparison. Without the
kept order the line ends 346 to 420 px above the ticks.

`journeys/android-journal-reference.sh` runs the same way. Add opens
the list, typing `oat` filters it, a pick writes `[[oatmeal]]`, and the
line saves with `#food`. A plain line saves with no tag. A pick in the
middle of a line keeps the text after it. A tap on another block while
a line is open counts Return against the block now showing. Two lines
typed in one minute keep the order typed. The frames show the list
above the keyboard.

`journeys/android-journal-merge.sh` writes the daily note under the
open line, as Obsidian does. Part one fires a write and a keystroke
together, then saves twice. Part two merges a line above the operator's
own line and checks the caret. Part three adds a block above the open
line and checks that nothing above it moves. It needs an app built
after the 2026-12-08 merge fix to pass.

`journeys/android-journal-kill.sh` stops the app while a line waits. It
opens a line, then writes the note as another app does, so the save
stops. It dismisses the toast and force-stops the app. The next start
must save that line once with the Journal tab unopened. It then types a
line and force-stops the app with the keyboard up. Those keys must land
once too, and one more start must add nothing. It puts the day's note
back at the end. A build from before 2026-12-27 loses both lines.

`journeys/android-journal-header-focus.sh` checks the header takes no
focus. It reads the header node as neither focusable nor clickable.
The food count reads before the day's title. It then presses Tab, which
leaves touch mode. The view Android focuses must not hold the food
count, so a build from before the fix fails. The shot after the Tab is
the acceptance frame. Last, a tap on the header closes an open line.

## Gotchas

- A hardware `ENTER` on the emulator hides the soft keyboard, and the
  app then ends the session, as its rule says. Send Return only with
  the soft keyboard up.
- The page's field does not expose its text to a UI dump, so
  `android-drive.sh type` cannot read it back. Type paced and prove the
  write with `note`.
- The field keeps one slot in the page across a save and a tap on
  another line. A remount drops the keyboard and the keys typed before
  the new input takes focus.
- A journey never waits for the keyboard between a tap and the typing
  after it.
- The web has no soft keyboard. A click outside the field is its close.
- The status bar can keep a stale offset, so it reads an hour behind
  the app and the device's `date`. The app is right. `adb shell am
  crash com.android.systemui` makes the bar read the zone again.
