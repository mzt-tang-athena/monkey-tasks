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

**An entry leaves in three ways.** Its text lands, the user discards it,
or the user dismisses it. Nothing else removes one, and no timer runs.

**Dismiss hides a message and keeps the text.** The draft waits where the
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

**Open goes back to a note page that is already open.** It closes the
pages above that page, and saves a note there first. The stack can also
move the open page to the top, but Android then keeps drawing the old one.

**A draft file records its failed save.** It holds the time and the
reason. After a restart, only a draft whose save failed says "not saved".
A draft that nobody tried to save comes back without a word. A file with
no such record, or with a damaged one, still keeps its text.

We rejected these options:

- A `showing` check in each toast. Each new toast had to know of all the
  others, and a missed pair lost a failure.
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

**A failed date or list lives as long as the app.** Only text has a draft
file, so a restart still loses that change and its message.
