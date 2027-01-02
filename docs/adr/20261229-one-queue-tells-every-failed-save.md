# One queue tells every failed save

- **Status:** accepted
- **Date:** 2026-12-29

## Context

Five places can fail a save. They are a task, a capture, a new note, an
Inbox note and a Journal line. Each drew its own toast, and each decided
on its own when to show it.

Those decisions clashed. A failed task hid a failed note, and opening the
note's sheet then dropped the note's failure. Two toasts could draw at
the same spot. Each new toast needed a new exception in the others.

## Decision

**One queue holds every "not saved" message.** `app/src/lib/unsaved` holds
its rules as plain functions. `UnsavedProvider` holds the queue and draws
its one toast. An owner reports its entries, and never draws them.

**An entry is the write that failed.** It holds the sent text, its
destination and the time. The user can type something else, open a
sheet or change the day on screen. None of that changes the entry.

**A failed task or note under Add is a file of its own.** The first
version put the failure on the draft that Add shows. The app then said
"not saved" about text that nobody had sent. Opening Add on another day
also moved the failed task to that day. Now Add shows a copy, and the
first change to the copy starts a second file. Closing Add keeps both.
The message still names the text that failed, and Add shows the newer
text. Sending the failed text again from Add replaces its entry.

**Retry sends what failed.** It uses the same words, list and day. It
reads "tomorrow" from the day the user first pressed Send.

**A task field or an Inbox note holds one text.** What the user types
there replaces the failed text, as in any editor. The draft file keeps
the text that failed beside the newer one. A task's message names the
one that failed. Discard ends that one, and leaves newer text in its
field. An Inbox message says that the user typed more since.

**One place sends and retries, above every screen.** `SendsProvider`
reads the failed tasks and notes when the app starts. The first version
read them from the sheet behind Add. A tab that nobody opened then kept
its failure to itself. The task editor and the Inbox editor already
report from above the screens.

**An entry leaves in three ways.** Its text lands, the user discards it,
or the user dismisses it. Nothing else removes one, and no timer runs.

**Dismiss hides a message and keeps the text.** The text waits where the
user typed it. Discard drops the text too.

**The last to fail shows first.** The toast counts the others, and the
next one shows as soon as that one leaves. Order comes from the time of
the failure, not from the order of the sheets.

**An entry shows on every tab, and under no sheet.** It sits above the
tab bar, or above the keyboard. It waits while a sheet is open, because a
switch would leave that sheet's text behind.

**An entry takes no press for its first 400 ms.** Two quick taps on
Discard would otherwise drop the text of the next entry too. The Journal
guards its own second tap for the same time.

**A short message sits above the entry.** Task deleted and its Undo keep
their five seconds. `ToastFloor` lifts every other toast clear of the
entry.

**Open goes back to a note page that is already open.** That page asks
the router for itself by its own key, and the router closes the pages
above it. Each closed note keeps its text and saves behind the user. A
save that fails there joins the queue. The router's `dismissTo` knows a
page only by its route name. From note B it turned B into a second copy
of note A. The stack can also move the open page to the top, but Android
then keeps drawing the old one.

**A draft file records its failed save.** It holds the time, the reason
and the text. After a restart, only a draft whose save failed says "not
saved". A draft that nobody tried to save comes back in its sheet
without a word. When a start hides it instead, the queue tells of it in
other words (ADR `20270102-text-a-start-hides-gets-a-message`). A
file with no such record, or with a damaged one, still keeps its text.

We rejected these options:

- A `showing` check in each toast. Each new toast had to know of all the
  others, and a missed pair lost a failure.
- A failure as a mark on the draft. Each way to change a draft then had
  to know when to clear the mark. A missed one told a lie.
- Typing that ends the entry. One more letter would hide a failed save.
- An empty Add while a failure waits. A user could not correct the text.
- A tab that loads at the start because it holds a failure. Each new tab
  and each other first page needed the same care.
- A stack of toasts. Two entries at large text fill a small phone.
- A guess after a restart that every kept draft had failed. It would
  report a failure for text that nobody tried to save.

## Consequences

A new kind of unsaved text reports to the queue, and needs no rule about
the others.

A failure now follows the user to the other tabs. A capture's toast once
showed on its own tab only (ADR `0040-type-scale-and-layer-order`).

An older version that knows drafts ignores the record. It keeps the text,
and drops the record on its next write to that file. Version 1.5.1 knows
no drafts, so it leaves the files alone.

**A Journal line tells on its own tab.** The tabs load the Journal at the
start when a line waits, and it saves the line again. A start on Settings
or on a note has no tabs yet. The line then waits without a word.
Ticket `20261229-a-waiting-line-tells-on-any-first-page` moves it.

**A corrected task leaves the first text in the queue.** The user sends
"Buy oat milk" over a failed "Buy milk". The app cannot tell a correction
from a new task, so the first text stays until Retry or Dismiss.

**A failed date or list lives as long as the app.** Only text has a draft
file, so a restart still loses that change and its message.
