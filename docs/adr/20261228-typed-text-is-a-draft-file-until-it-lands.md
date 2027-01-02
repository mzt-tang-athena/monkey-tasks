# Typed text is a draft file until it lands

- **Status:** accepted
- **Date:** 2026-12-28

## Context

A sheet kept its text in React state. Android destroys that state when
it kills the app. A new font size, bold text, display size or language
destroys it too. The text went with it.

The Journal has the same problem and an answer of its own (ADR
`20261227-a-journal-line-is-kept-until-it-lands`). It keeps a line in a
file, and a start sends that line to the save queue.

## Decision

**Each unsaved text is one file, and a start puts it back in its
field.** `app/src/lib/drafts` writes the file on each key, through the
JSON store that the Journal uses. The file is the only copy outside
React. A new activity and a new process both read it.

**A start never saves a draft.** Only the user writes to the vault, with
Send, Save or Back. A Journal line has an address in a note, so the app can check
whether it landed. A new task has none, so a replay could write it
twice.

**The file goes when the save lands, or when the user empties the
field.** Closing the sheet keeps the text, and Add shows it again. A tap
outside the sheet closes it, so it keeps the text too. A failed save
keeps it as well. No draft expires. ADR
`20261229-one-queue-tells-every-failed-save` says what a failed text
does when the user types a new one.

**A start opens the sheet that was open.** It opens the newest such
draft, on its own tab, and on its own day for the Planner. An alert or a
link that started the app wins, and a message tells of the draft. A link
means any start that the router opens on a page other than Lists. Any
start hides every open draft first. A font change just after an alert
would otherwise open a sheet over the task. ADR
`20270102-text-a-start-hides-gets-a-message` holds the places of a draft.

**The pill names the list a capture goes to.** Each draw works out the target.
The kept list holds while the screen offers it. After that, the screen's
own list takes over. The file keeps the user's pick, because the first read
of the vault may not have found that list yet. The save uses the target
on the pill.

**A pick lasts until the screen's own list changes.** Three tasks in a
row go to the list picked for the first. The screen holds that pick, and
the file carries it over a restart.

**The screen gives the day.** Capture from Today still dates the task
today, whatever its list (ADR `20261125-today-list`). Today on the pill
does the same from any tab. The Planner gives the day it shows. A new
process opens on Today, which could date a task typed on Main. The start
opens Today only for a capture typed there, and the pill's list for any
other.

**A start counts once the screen commits.** React may throw away the
first render of the root layout and draw it again. The second render gets
the same draft and the same tapped alert.

**A task's draft belongs to its task.** The name and the note have one
file each. A file holds the vault folder, the task's uri, and the note's
text from the start of the edit. Opening the task shows the draft, and opens the note
editor when the note has one. A rename in the app moves the draft. A
delete drops it. A draft of another vault folder waits for that folder.

**One owner holds a task's draft.** `use-task-drafts.ts` writes the file
and its own copy in memory in one step. No other code writes or ends a
task's draft. The sheet asks the hook for the text each time it opens, a
tick that failed included. Copy text and Discard end the draft there, and
drop the failed save with it. The editor once kept a second copy. That
copy went stale, and a failed tick wrote old text over new.

**Text typed back to the saved value clears its draft, except during a
save.** The save may land before a kill. The file then holds the only
trace of the newer text.

**The newest draft of a field shows.** An older one stays on disk and
shows on a later open. Its first save refuses, because the field has
changed since.

**A save writes only the fields that the user changed.** `saveTaskEdit`
reads the note on disk again and applies those fields to it. The first
save, Retry, a tick and a returned draft all use it. The editor once
wrote every field that the sheet held. A new name then erased a due date
from another device, and so did Retry.

**A save refuses when the same field moved.** The refusal names the
value that it found on disk. Retry replaces that value alone. When the
value moves again before Retry, the save refuses again.

**A save also refuses when the task closed or opened meanwhile.** A done
or dropped task counts as closed. Any edit then asks first, whatever
field it changes and whoever closed the task. Done on a repeating task
makes the next note, and a new date is often meant for that one. The
filled circle would be the only sign that the date went onto the old
note. Retry writes the user's field and leaves the task closed. The next
note keeps the schedule. A new status is the exception, because it says
what the task becomes. A returned draft remembers the task's state from
when the user typed, so it asks too.

**A few fields move together.** A repeat rule fits the due day on disk,
because the rule names that day. A kind decides which fields a note can
hold. An evergreen holds no date. A new date on a note that turned into
one brings the sheet's kind back, and the save asks first. A note and its
reference links share the body, and count as one field.

**A button on a reminder has no rule of its own.** Done and Didn't do
close the task, so any edit asks. Later and Tomorrow move the date and
the reminders, so an edit to one of those asks. Another device and a tap
elsewhere in the app meet the same two rules.

**A tick carries the state that the user saw.** The circle on an open
task means done, and the circle on a done task means open. The tick once
read the state again after the save, and took the opposite. A press on
the reminder had closed the task by then, so mark done opened it. A tick
on a task that already holds the state now changes nothing.

**A lost task offers its text.** After a good read of the vault, a toast
names the text of a task that the app cannot find. It offers Copy text
and Discard. It stays until a tap, or until the task comes back.

**A save that fails under a closed sheet shows a toast.** The failed
save already waits in the editor's state, and the toast reads it from
there. It names the task. Open brings back the sheet with the change and
Retry. Discard drops the change and its draft. The message also goes when
the change lands, or when the note comes to hold it. ADR
`20261229-one-queue-tells-every-failed-save` says which failure shows.

**Closing the task sheet does not close its draft.** Closing saves the
text. A draft that outlives the close holds a save that failed. The next
start opens that sheet again, which shows the user the text.

**An Inbox note's draft belongs to its note.** The file holds the vault
folder, the note's uri, the body, and the note's bytes from the first
key. `NoteEditsProvider` is its one owner, and it runs the save too. It
sits above the router, so a save that ends after the screen has gone
still reports. The editor reads the text from there and holds no copy.

**Back saves an Inbox note.** The Journal and the task sheet do the
same. The operator chose this on 2026-12-28. The system Back and the
browser's Back both save, and leave once the note holds the text. A
clash or a failed save stays on the page and says so. With nothing
typed, Back leaves at once and writes nothing. Cancel and Reload note
drop the text.

**A link or a tab does not save.** It leaves the note, and the draft
waits there. The next start opens that note again.

**A save that fails off the page says so in a toast.** Open leads back
to the note. A lost note shows the toast of a lost task.

**An Inbox save changes only the lines that the user typed.** A text field
can turn every line ending into its own. The app shows the body with
plain line breaks and no byte order mark. It puts the file's own endings
and mark back before it compares or writes. Text typed back to the
opened text is no draft, whatever the file's endings. Two edits to a
note with mixed endings can still move an ending to the next line.

**A return cannot trap the user.** The app marks the draft hidden before
it opens the sheet. It marks the draft open again once the sheet has
stayed up for one second, or on the next key. A draft that crashes the
app opens once. The next start is a normal one, and a message tells of
the text.

**Only the text must be readable.** A bad list, day or reference falls
back to the screen's own. A file with no readable text stays on disk and
leaves a breadcrumb.

**The app log never holds the text.** A new note's name is the text the
user typed, so the log says "a new note" in its place.

**Each draft has its own file.** Add during a save starts a second
draft, so the first save clears the first draft only.

We rejected these options:

- The Journal's kept lines for every field. That file holds block
  addresses and save attempts, which exist to replay a save.
- A longer `android:configChanges` list. It does nothing for a killed
  process.
- A copy in memory for a new activity, and a file for a new process.
  Two paths need two sets of tests, and the file covers both.
- A write after a pause in typing. A kill gives no warning, so the last
  words would go.
- A due day kept with the text. The pill then said Today while the task
  saved with no day.
- A Retry that takes the note on disk as its new base. The save then
  still wrote every field, and erased the other device's change.
- A merge of two edits to one note. The app cannot tell which lines the
  user meant to keep.

## Consequences

A kill in the middle of a write costs the last key at most.

**A capture that landed does not ask again.** The app can die after the
note lands and before the draft file goes. The other order could lose the
task. The next start finds the note and drops the draft. ADR
`20270102-text-a-start-hides-gets-a-message` says how. We first accepted
that the text showed twice.

Each key writes a small file before the next frame. On an emulator that
adds about 4 ms to a key.

**A failed date or list lives as long as the app.** Only a name and a note
have a draft file. When Android kills the app before a tap on the toast,
a failed date, list, repeat or reminder goes.

**A task that another device renamed counts as gone.** A task has no
identity apart from its file. The toast then offers the text to copy.

**An old link can hold a draft back.** Android gives the link that
started the app to each later activity. The app then opens that page
again, and a message tells of the text.
`20261228-an-old-link-does-not-open-again` covers it.

The caret and the scroll position do not come back. Two web tabs share
one draft.

**A browser asks before it closes a tab with an unsaved Inbox edit.**
The router's guard on Back adds that prompt. The text is safe with either
answer.

## Amendment, 2026-12-28: a clash shows both values

Retry after a clash replaced a value that the user could not see. The
operator approved a banner that shows both.

**The banner compares two whole tasks.** `Keep mine` leaves one of them,
and `Use theirs` leaves the other. `taskAfter` works out both with the
code that saves them. Each field that differs gets two lines, `Mine:`
and `Theirs:`. A field that is the same in both tasks gets none. The
first version listed the fields that clashed. It missed a kind that went
with a date. It also named a repeat with a date that neither button
saved.

**One answer covers every field in the list.** `Keep mine` writes what
the user typed. `Use theirs` takes the note's values and ends the draft.
A question for each field makes the user do the same thing many times. A
user who wants a mix picks `Use theirs` and changes one field again. A
failure that is no clash keeps the plain Retry.

**A field that did not clash saves with either answer.** The list leaves
it out. An edit made while the banner shows waits for the answer.

**A button saves only the task that the banner showed.** When any field
of the note moves before the tap, the banner asks again. A move of a
field that is not in the list counts too.

**An answer counts only for the question that showed.** An edit can
start a save while a later question shows. That save uses no earlier
answer. It asks about each field that still differs, even one that the
user answered before.

**The banner names the close, finished or dropped.** `Keep mine` saves
the edit, and the task stays closed. The banner shows each field that
the edit changes. A new status or kind that would change how the task
ended stays out, and the banner says so. This replaces the exception for
a new status above. It holds while the banner shows, for a status picked
then too. Once the user has answered, a new status works as before.

**The banner asks only when an answer matters.** A change made during a
save can leave both buttons with the same note. The app then saves the
rest without a question. The banner names `Keep mine` only when it has
that button.

**Nothing goes unless the user could see it.** A property test makes two
whole tasks, presses both buttons and compares the two notes. Each field
and line that differs must be on the banner, or behind its one button. A
name that the user gave up earlier shows again when `Keep mine` would
now write it.

**A long text shows each part that differs.** The banner shows the first
two parts of a field, with the words on each side. One button gives the
number left out and shows every part whole. The buttons stay on screen.

**Two different values never look the same.** The banner compares the
two texts as it draws them, after it shortens them. When a space, a tab
or a line break differs, those get a mark: `·`, `→` and `¶`. An empty
line shows with the line beside it. One empty line at the start or end
of a note is layout. It shows only when nothing else differs. Two
repeats with the same words show their next dates, and then their rules.

**`Keep mine` leaves plain lines under Reference alone.** The tiles show
only the links there. A web address or a door code from the other device
stays. When the user changed those lines too, in the note editor, the
banner shows both. The two notes do not merge on their own.
`20261229-two-notes-merge-on-their-own` asks the operator about that.

**`Use theirs` has no undo.** The banner shows both values before the
tap, and the button's name says which one stays. The sheet still holds
the user's full text at that point. An undo needs a second copy of the
draft, and a restart could bring that copy back.

**The draft file goes when the answer lands.** A kill between the tap and
the write brings the text back, and the save asks again.

`use-task-drafts.ts` still ends every draft. The session keeps the names
of the fields that the user gave up in `taken`. It keeps no second copy
of a value. It does keep the note that the banner showed, so that a save
can tell if it moved. `lib/clash.ts` works out the question from the
session.

## Amendment, 2027-01-02: a draft leaves a note that took its name

Another device can rename or delete an open task, and give its name to a
new note. The draft went by the file, so the new note showed the text.

**The sheet closes, and the app offers the text.** `leaveTakenNames` runs
after each good read, before the toasts. It asks `sameNoteBetween` about
each draft. A draft whose note has gone moves off that address, and
counts as the text of a lost task. ADR
`20261210-how-the-app-writes-the-vault` says how the app tells two notes
apart.

**A draft keeps the notes that lay beside its task.** After a restart the
app must know which notes are new, and where an old one went. The
draft file holds `beside`, the notes with the same `created` at the last
key. Each has its address and its text. A task that the app made
names its second, so its list is empty as a rule. The list leaves out the
task itself. A rename in the app would turn that entry into another note.
The cached rows could not serve. They hold one tab, and they can be older
than the draft. A draft file from an older version has no list. Each note
of that day then counts as new, which can close the sheet. An old task
that took the name goes unseen when the two share a line.

**An answer on the banner asks the same rule.** When another note took
the name, `Keep mine`, `Use theirs`, a tick and a delete all stop there.
The banner then shows no value of that note. In the open cases of ADR
`20261210-how-the-app-writes-the-vault` the app takes the new note for
the task. The banner can then show its value, and an answer reaches it.

**The app also names an unsaved date or list.** Neither has a draft
file, so the sheet's own state keeps the change until Discard. When text
and a date wait together, the toast counts both.
