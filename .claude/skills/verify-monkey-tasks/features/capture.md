# Capture

The add button in the bottom bar opens a capture sheet. The user types a
task in plain words. Chips under the field show the date and time the
parser read. Send writes a new task note and the row lands in its dated
section on the current list.

## Sub-features

- `capture-open` opens the sheet from the bottom bar on Lists and on Planner.
- `capture-parse` shows day and time chips for a date phrase.
- `capture-send` writes the note and lands the row.
- `capture-reference` links a References note when the target is a list.
- `capture-fail` keeps the draft and offers Retry when the write fails.

## How to get to it (user POV)

- Tap `Add` (accessible name `add task`) in the bottom bar.
- On Planner, the sheet takes the picked day as the due day.

## Driving it with Playwright

Preconditions: a fresh page on `/`.

- **Open.** `getByRole("button", { name: "add task" }).click()`. A field with placeholder `Add a task` takes focus.
- **Type.** `getByPlaceholder("Add a task").fill(capture.typed)`. Chips `Fri 30` and `5:00 PM` show.
- **Send.** `getByRole("button", { name: "send task" }).click()`. `row(page, capture.name)` shows under `Fri, 30 Oct` with `5:00 PM`.
- **Side effect.** `noteText(page, "Tasks/Buy stamps for card.md")` contains `due: 2026-10-30`. After `returnToTab` the row is still there.
- **Reference.** With a list target the sheet shows `link a reference` after the field. The picker searches `References` by name or ingredient. The chosen name stays as `remove reference <name>`, and Send writes `## Reference` with one link per line. The control hides on Main. Done, Escape or a link puts the caret back in the capture field (ticket 20261126-reference-keeps-the-keyboard).
- **Failure.** Call `failNextWrite(page, "<name>.md")` before Send. A toast offers `retry capture` and `dismiss capture failure`. Retry writes the note once. The toast shows on every page until then, a start on `/settings` included. Text typed over the failed one under Add waits beside it. Retry still writes the first text on its first day.
- **Proof.** `journeys/capture.journey.ts` runs the open, type, send and side-effect steps with four screenshots. `journeys/references.journey.ts` covers the link on a list target. `journeys/android-capture-reference-keyboard.sh` proves the caret and keyboard on the emulator. `journeys/android-typed-drafts.sh` types a capture and a note. It changes the font size, kills the app in the background and force-stops it. The text must come back unsaved each time, and save once on a tap. It then kills the app as each one saves, and 10 times while keys land. It also sends a capture from Main that it typed on Today. Last, a link starts the app while a note waits. `journeys/android-hidden-text.sh` proves the message for text that a start took off screen.
- **Hidden text.** Fill the field, then load `/settings`. An alert says `<text> is not added yet.` and offers `open the unsaved new task` and `dismiss the unsaved new task`. Open shows the sheet on its own tab. Close the sheet by hand instead, and no start says a word. A kill just after Send landed says nothing either, and leaves one note. The journey's `landed` part proves that on a phone.

## Gotchas

- The landed row is below the fold on Main. Scroll it into view before the screenshot.
- A name with a colon cannot be a file name. The note path drops the colon and the note keeps the name as `title:` (ADR 0028). Use `colonCapture` from `data.ts`.
- The sheet must close when its tab loses focus. PR #80 broke this, so check a nav press and the keyboard Tab path when you touch the dock.
- Keyboard insets and the sheet riding the keyboard are native only. The web cannot prove them.
