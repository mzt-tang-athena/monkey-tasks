# How the app writes the vault

**Status:** accepted

**Date:** 2026-12-10

## Context

The app writes notes straight into the vault folder (ADR 0002).
Obsidian runs on the same phone, with Self-hosted LiveSync. LiveSync
copies each note to the CouchDB server on athena, and from there to
the other devices. Two programs then write the same files on the phone.

The operator finds the app's writes error prone. Each feature grew
its own rules: the tick, the reminder buttons, the Journal, drops and
the editor. `docs/reference/write-paths.md` maps every write as it
stands today.

### What LiveSync does with a file the app wrote

We read LiveSync 1.0.54's source and the server's setup. We did not
test it on the phone.

**It notices late.** LiveSync sees a file change only through
Obsidian. On Android that is the next time Obsidian starts, or a
manual scan. A write made while Obsidian sits closed waits.

**It merges, or asks.** When two devices change one note, LiveSync
keeps both versions. It merges them line by line when the changes
do not touch the same lines. When they do, it shows a dialog, and
the note waits for a person. It makes no conflict copy.

**It trusts the file.** A file that differs from what LiveSync
last wrote counts as a new edit. LiveSync never asks what the
writer read first.

**A stale write wins.** Say LiveSync puts a desktop change into
the file. Then the app writes text built from an older read. The
old text becomes the newest version, with no conflict and no
dialog. The note loses the desktop change.

**A file's time means little.** LiveSync rounds file times to two
seconds, and it treats any change as an edit. The time cannot tell
the app whether a file moved under it.

`docs/reference/livesync.md` holds the details and the source files.

### What went wrong before

We found 26 past write bugs in the tickets and the fixes. The list,
with each bug's cause and fix, is a
[comment on PR #295](https://github.com/mzt-tang-athena/monkey-tasks/pull/295#issuecomment-7603855369).
Four causes account for 17 of them:

| Cause | Bugs | Example |
| --- | --- | --- |
| A write from an old read | 5 | old text over a new tick |
| A lossy round trip | 5 | a quote gained a backslash |
| The screen and the file disagreed | 4 | a drop flashed the old order |
| One action ran twice | 3 | a second next note |

Eight more had causes of their own, such as SAF's write that did not
truncate. One came from another app writing at the same time:
Obsidian edited a Journal line while the operator typed.

No bug came from two in-app writes racing. The one vault queue from
ADR 0037 removed that shape. No bug came from a reminder button yet.

### What the app gets right, and what it lacks

Most writes already read the note fresh and change only the lines
they touch. A tick already names its end state, `to: done` or
`to: open`, and writes nothing when the note holds it. Four gaps
remain:

**Two queues write notes.** In-app writes share the vault queue.
Reminder buttons, the Snooze sheet and the failure Retry use the alarm
chain. Nothing orders a press against a tap on the same note.

**Three writes skip the check.** Untick, a field change and a reorder
read the note, then write with no check. They bury a LiveSync write
that lands between the two. Delete reads right before it removes.

**Fast taps each write.** Ten taps alternate done and open, so each
one writes. A repeating task makes and deletes its next note in turn.

**A press lives only in memory.** The notification is its one lasting
record, so it stays up until the whole write ends.

## Decision

All note writes run in **one lane**. Each write patches only its own
lines, after a fresh read and a check. The app **keeps each reminder
press in a file** until it lands.

```mermaid
flowchart LR
  tap[Tap, Journal, Inbox] --> q[Vault queue, TanStack]
  q -->|newest tick per task| lane[One vault lane]
  button[Button, Snooze sheet, Retry] --> kept[Press file]
  kept --> lane
  lane -->|read, patch, check, retry| note[Note file]
  gate[Read gate] -. waits for .-> q
  gate -. waits for .-> lane
  note --> ls[LiveSync, when Obsidian runs]
```

**One lane.** A plain module in `lib/vault` runs note writes one at a
time. It needs no screen. The vault queue's writes run their file work
in it: tasks, the Journal and the Inbox. The presses run in it too.
The vault queue stays for what it does well: tap order, the rows on
screen and the failure list.

**The lane has one owner.** Android runs every press in the app's
process, in its one JavaScript runtime. Which code runs the press
depends on the app's state:

| App | What runs the press | Source |
| --- | --- | --- |
| Open, in front | the listener in `_layout.tsx` | `ExpoHandlingDelegate.kt:150-177` |
| In the background | the headless task, and the listener, in the running host | `RNHeadlessAppLoader.kt:34-51`, `ExpoHandlingDelegate.kt:160-177` |
| Killed | the headless task, in a host it starts | `RNHeadlessAppLoader.kt:34-51` |

- With a screen in front, expo-notifications skips the headless task.
- In the background, one press reaches both the headless task and
  the live listener. Each makes the same press, and a key holds one
  press file, so the second adds nothing. The press acts once.
- A screen that opens during a headless press takes its host over.
  `RNHeadlessAppLoader.kt:61-69` keeps the host when a screen holds it.
- Both files sit in `node_modules`: expo-notifications and
  expo-modules-core.

A press and a tap share one runtime in each case, and one module holds
the lane. Step 1 proves each row on the emulator.

**Work in the lane never waits for the alarm chain.** A write leaves
the lane before its alarms move. Otherwise a press that holds the
alarm chain and a write that waits for it could block each other.

**The read gate sees the lane.** Today `vaultIdle` counts only vault
mutations, and a press runs outside them. It also waits until the lane
is empty. Opening the app mid-press then never reads a note mid-write.

A read can also be past the gate already when a press starts. The
lane has no query client, so it cannot defer that read itself. It
tells listeners when a job starts and when it goes idle. Idle means
the lane's queue is empty: no job runs and none waits. The tasks
store adds one listener. It knows the vault root that
`tasksKey(root)` needs:

- A press starting defers the task read, with `deferRead`.
- The lane going idle, with no vault mutation pending, runs the
  deferred reads. Two queued presses run them once, after both.
- A vault-queue write keeps its own `deferRead` in `onMutate`.
- The listener mounts once, at the app root, with the tasks
  store's provider. A headless host with no screen has no reads,
  so no listener.

The bridge covers the cached task reads. A press writes only task
notes. The task editor takes its text from the row of the task
read. A press can change the note while the editor is open. The
editor's save carries the text it started from. It meets the change
and shows "The note changed on disk", with a Retry. The press
lands, and the draft waits for the user. The app loses neither.
The Inbox editor reads on its own through `vaultIdle`. No press
touches an Inbox note. Only another app can change one under it.
The editor's own text check covers that.

No wait can loop. A read waits for the lane. The lane waits only for
its own file work. The listener calls `deferRead` and does not await
it, because a press puts nothing in the cache. A vault-queue write
awaits its cancel in `onMutate`, before it enters the lane.

**Only the lane can write.** The adapter the app hands out can list
and read, but cannot change the vault. A lane job gets the one handle
with `write`, `create`, `remove` and `makeFolder`. Code that holds the
reader cannot call `write`: tsc stops it. A lint rule stops any import
of the writer outside `lib/vault`. Together they keep every write in
the lane. The lint has known limits: `as unknown as`,
`adapter["write"]` and a destructured `write` still get past it.

**Every patch reads, checks and retries.** One function patches a
note. It reads the file and applies the change to that text. It
writes only when the file still holds that text. A changed file means
read and apply again, up to three times. Tick, untick, a field change,
a reorder and its undo, and the presses all use it. Deletes keep their
read right before the remove, since SAF has no checked delete.

**A write states an end state.** "Done", "due: Friday", "order: 3".
Never "flip it". A write whose end state already holds writes nothing,
so a retry or a replayed press is safe.

**A tick's end state includes its next note.** A tick on a repeat
makes the next note first, then marks the task done. A kill between
the two leaves the next note and an open task. A replay, or a fresh
tap after the restart, would then make a second next note.

Before it makes one, the tick looks for a next note that links back
to the task:

- It lists the task's folder once. The candidates are the next
  note's name, `<title> <day>.md`, then `<title> <day> 2.md`, `3`
  and up, in the order `spawnFileName` counts them.
- It reads each candidate in turn. One whose `recurrence previous`
  link names this task is its next note. One whose link differs
  belongs to another series, and the look skips it.
- It keeps the first match, edited or not, and only marks the task
  done. An edit there is the user's, so the tick leaves it alone.

The look costs one list and a read or two.

**The row follows the note.** The note the look finds can already
have a row. After a restart, each row's id is its uri. When a row
holds that uri, its id wins, and the tap's pending row goes. Three
paths reach this:

- a fresh tap after a restart;
- a tap again after `SuccessorKeptError`;
- a tick after an untick that left an edited next note.

**The tick names its time.** A quest's next day counts from its tick.
`CompleteOptions.at` carries that time. An in-app tick passes its tap
time. A press passes its press time, so a replay names the same note.
Three places in `task-actions.ts` read the clock today, and
each takes `at`:

- `completeTask`'s moved due, `tickedDue(before, at)`;
- `settleTask`'s `nextDue(before, at)`;
- `spawnInput`'s anchor, `tickedDue(task, at)`.

This one rule lives in `settleTask`, so it covers a press replay, the
in-app tick, and Didn't do. It replaces the `kept` option, because a
retry after `SuccessorKeptError` finds its note the same way.

The look has known limits:

- A kill lands in that window, and the quest gets ticked again in
  the app on a later day. That tick names a new day and makes a
  second note.
- A kill lands in that window, and the user renames the next note
  in Obsidian before the press replays. The look reads only the
  names it computes, so it misses the note and makes a second one.
- The user copies the next note by hand under a counter name. The
  copy carries the same link. The look keeps the first in counter
  order and makes nothing. The copy stays as the user left it.

We weighed the other order: done first, then the next note. A kill
between them leaves a done task with no next note. A replay sees
"done" and stops, and a lost tap has no replay, so the series ends.
ADR 0027 picked the order that never loses a series. We keep it.

**A waiting tick gives way, in the vault queue.** Ticks wait in the
vault queue, not in the lane. TanStack runs one mutation of the scope
at a time, so the lane never holds more than one tick. The others wait
paused, with their variables (query-core 5.104.5, `types.ts:1829`).
The queue runs with `networkMode: "always"`, so paused means only
waiting its turn.

When a tick's turn comes, its `run` asks the cache, with
`getMutationCache().findAll({ mutationKey: [VAULT_SCOPE, "tick"] })`,
for a paused tick of the same task. Every paused tick sits behind this
one in the queue, so it came later. Order needs no other check. If one waits, this
tick writes nothing, and the newer tick carries the rows.

- Taps that land during one write make at most two writes: that
  write, and the last tap.
- Slower taps make one write per finished write, never one per tap.
- The queue itself does not change. Only the tick's `run` and its
  rows learn the rule.
- Only the tick gives way. The table below says why.

**The app keeps a press until it lands.** A button, the Snooze sheet
and Retry each make a press. The press goes into its own file in the
app's folder, named after its key. The app writes it under a temporary
name, then moves it into place. The notification clears once the file
is in place. The lane runs the press.

The press file is the press's one lasting record. It replaces the
claim file, `handled.ts`, so two records can never disagree. A press
file holds one of two states:

- **Waiting.** The press has not landed. Each JavaScript start runs
  every waiting press, with the app killed or open.
- **Landed.** The write and its alarms have landed. The file stays six
  hours, so a repeat of the press does nothing. Then it goes.

A press that fails records its failure, then its file goes. The same
button then acts again, and Retry makes a new press. A press whose key
already has a file adds nothing: the lane holds one job per key.

Each state change is a temporary file moved into place. The alert
stores need the same write, so step 4 builds it once. Its read has
one rule. A missing target falls back to a whole temporary file, and
a torn one goes. The press file uses that helper.

What a kill leaves behind:

| Kill | On disk | Next start |
| --- | --- | --- |
| Before the file is in place | a temporary file, or nothing | a whole one is the press and runs; a torn one goes; the notification is still up |
| After the file, before the write | waiting | runs the press |
| A repeat, after its next note, before done | waiting; a next note, the task open | runs it; finds that next note by its link, keeps it, marks the task done |
| During the write | waiting; the note old or new | runs it; the end state stops a second change |
| After the write | waiting; the note new | writes nothing, moves the alarms, marks it landed |
| After landed | landed | nothing |

A kill inside SAF's own write can still tear the note, as for any
write today. The rerun then fails and posts its failure.

**A kept press carries its base.** A press names the note, the action
and the ring it answered. It writes nothing when the note no longer
rings at that time: done, dropped, or moved. A press can outlive a
later edit, and this stops it from undoing that edit.

**The Journal and the Inbox keep their rules.** A Journal save
carries the whole note text the page planned it on. It stops when the
file differs, or when its block has left the note (ADR
`20261127-journal-tap-to-write`). That is this model's base rule
already. Tests cover a replay that already landed
(`format.test.ts:364`) and two appends (`format.test.ts:498`). The
task editor and the Inbox editor keep their text check, because a
body has no smaller field.

### What each write is, and what it gives way to

| Write | One unit | Notes it touches | Gives way to |
| --- | --- | --- | --- |
| Tick, untick | one tap | the task, its next note | a newer waiting tick of it |
| Field change | one change | the task | nothing |
| Reorder drop | one drop | each moved note | nothing |
| Clear done | one tap | each done note | nothing |
| Delete, restore | one tap | one note | nothing |
| Editor save, rename | one save | the note, or new and old | nothing |
| Capture, evergreen, Inbox note | one note | a new note | nothing |
| Journal save | one edit | the daily note | nothing |
| Button, Snooze, Retry | one press | the task, its next note | nothing |

- A unit touches its notes in one lane turn. A drop that fails part
  way puts back what it wrote, as today. Clear done goes on past a
  note it cannot remove, and lists that note.
- Only the tick gives way. Fast taps are a real habit there, and each
  pair of taps on a repeat makes and deletes a note.
- A field change is one deliberate choice, so two in a row are rare.
  Giving way there would save a write and add a rule.
- A press never gives way. Each press is a button the user chose, and
  its press file already stops it from acting twice.

### What stays

- Lossy round trips stay the parser's job, with its own tests.
- The screen-and-file bugs need rules for the rows on screen. The
  settle step, the tick hold and the drop's rebase stay.
- A kill loses a tap still waiting in the vault queue, as today. The
  screen showed it, and the next start shows the file.
- A write still waits for Obsidian to start before it syncs.
- SAF has no atomic write, so a short gap stays between the check and
  the write. The app buries a LiveSync write in that gap. The gap is
  one read long.

## Options we weighed

Each row says what the model stops, and what it leaves.

| Model | Stops | Leaves | Cost | Distance |
| --- | --- | --- | --- | --- |
| 1. Queue per note | nothing new | fast taps, presses | a queue per note | medium |
| 2. Replayed log | double runs | lossy saves | replay rules | far |
| 3. Check and retry | old reads | two queues, presses | small | near |
| 4. CouchDB direct | late pickup | Obsidian still writes | a sync client | farthest |
| 5. Patch own fields | clobbered lines | two queues, presses | small | near |
| 6. Outbox of intents | old reads, double runs, lost presses, lost taps | lossy saves, screen order | a new store, lasting ids | far |
| **7. One lane** | old reads, double runs, lost presses | lossy saves, screen order, a tap at a kill | a lane, a patch helper, a press file | near |

**1. One write queue per note.** Per-note queues order the writes to
one note. ADR 0037 already rejected them: a tick and a drop touch more
than one note. They do not stop fast taps or keep a press.

**2. An operation log that replays onto the note.** A log in the vault
would sync, but Obsidian and the desktop cannot read it. A log in the
app's folder adds rules for order and for changed notes. The note
stays the truth anyway.

**3. Read, merge and check each write, with retry.** Most of this is
already there in `writeNoteIfUnchanged`. It stops a write from an old
read, which is LiveSync's one blind spot. On its own it leaves two
queues and a press held in memory. The pick includes it.

**4. Talk to the LiveSync database.** It would fix the late pickup.
The app would become a second LiveSync client. It must speak CouchDB
replication, LiveSync's chunks and its end-to-end encryption, and
work offline. Obsidian on the same phone would still write the file
from the database. ADR 0002 rejected this for the same cost.

**5. The app owns its fields and patches them.** The task writes
already patch single frontmatter lines. Small patches give LiveSync's
line merge its best chance. The pick includes it.

**6. An outbox of intents, with one writer.** This was the first
pick. Every write would go into a file in the app's folder, and one
writer would drain it. A review found what that costs:

- A file that two writers share, which a kill can truncate.
- Lasting ids for rows that live only for one session. A rename is a
  create and a delete, and a capture has no file yet.
- A unit and a key for every write that touches many notes.
- Moving the Journal and the Inbox.
- Rebuilding the rows on screen and the failure list, which the
  vault queue already gives.

That cost buys one thing the lane does not: a tap that survives a
kill while it waits. None of the 26 bugs came from that. The outbox
seemed needed because a press runs with no screen, so its writer must
live outside React. A plain module meets that. Only a press needs to
outlive a kill, so the app keeps only presses.

**7. One lane, end states, kept presses.** This is the pick. It keeps
the vault queue and its tests, and adds a small lane, one patch
function and a press file.

## Consequences

- One lane for every note write. A press and a tap on one note can no
  longer run at once.
- Only the lane holds a handle that writes, so a new write path cannot
  skip it.
- A tick on a repeat makes at most one next note and one row for
  it. That holds across a kill and a replay, apart from the look's
  known limits.
- The read gate waits for the lane. A cached task read never sees
  a press mid-write. The task editor leans on its save check.
- Every frontmatter patch checks and retries, so none writes from an
  old read, apart from the SAF gap.
- Fast taps on a tick that land during one write end in at most two
  writes.
- A reminder button can clear its notification at once.
- Each write is a small line change. When LiveSync later meets a
  change from another device, its merge most likely succeeds.
- A press file is new state with its own format and tests. It
  replaces the claim file, so the app keeps one record per press.
- A kill loses a queued tap. Revisit if a lost tap shows up.

The phone's LiveSync settings matter, and we could not read them.
Two of them would change the picture:

- `resolveConflictsByNewerFile` on lets the newer file win a
  conflict, so one side's change goes without a word.
- `writeDocumentsIfConflicted` on lets the database's pick overwrite
  the file while a conflict waits.

Both are off by default. The operator should keep them off.

The work runs in five steps. Each ticket proves itself.

| Step | Ticket | Proof |
| --- | --- | --- |
| 1 | `20261210-one-lane-for-vault-writes` | a press and a tap on one task, per runtime path |
| 2 | `20261210-task-patches-check-and-retry` | a model test with an outside writer |
| 3 | `20261210-fast-taps-on-a-tick` | ten taps in one write, at most two writes |
| 4 | `20261210-alert-stores-survive-a-kill` | a store torn mid-write |
| 5 | `20261210-reminder-buttons-feel-instant` | a kill at each point, a press run twice |

- Steps 2 and 4 need nothing. Step 3 needs step 1.
- Step 5 needs steps 1, 2 and 4. They bring the lane, the next-note
  lookup and the file write the press file uses.
- `0065-list-menu-actions` and `20261130-app-repeats-on-series` write
  many notes. They should land after step 2 and use its patch function.

## Amendment, 2026-12-24: a torn note heals at the next start

The sync model in PR #362 found what a torn note costs. LiveSync
saves the short note as the newest version, and every device gets
it. Nothing repaired it. This reverses two lines above. The kill
table said "A kill inside SAF's own write can still tear the note".
The rerun after it "fails and posts its failure".

Each SAF write now keeps its planned text in the app's folder before
it cuts the note. At each JavaScript start, one lane job runs before
any press. It rewrites a note that holds only the start of its plan.
`docs/reference/write-paths.md` lists the rules and what stays open.

We weighed three ways against what SAF and `expo-file-system` 58
allow:

| Way | What a kill leaves | Pick |
| --- | --- | --- |
| A sibling file, then a rename | no note, or a copy in the vault | no |
| A write in place, with no cut | the old tail past the new text | no |
| A kept plan, healed at start | a short note until the next start | yes |

- **A sibling file, then a rename.** SAF cannot rename over a note.
  `File.rename` works on paths only. `File.move` with overwrite
  deletes the note, then moves the copy (`CopyMoveStrategy.kt`). A
  kill between the two loses the note, and LiveSync spreads the
  delete. The copy also sits in the vault, so LiveSync syncs it.
- **A write in place, with no cut.** The provider opens "w" without a
  cut, and SAF refuses "rw". The API has no call that cuts a file to
  a length. A shorter text keeps the old tail, the bug ADR 0045
  fixed.
- **A kept plan and a heal.** The note can still be short for a
  while, but it never stays short. The plan sits in the app's own
  folder, where a move is one rename.

## Amendment, 2027-01-02: a write stays with its note

A note has no id of its own, so a write finds it by its file. Another
device can rename or delete that file and give its name to a new note.
The check above compares the file with a fresh read, and that read was
already the new note. A save, a tick or a delete from an open sheet then
changed a note that the user never opened.

**A save, a tick and a delete from the app carry the note they started
from.** `onlyThisNote` in `app/src/lib/vault/only-this-note.ts` wraps the
lane's writer for one row. Each read of the row's file asks whether it
still holds the same note. When it does not, the write stops with
`NoteTakenError`, and the app reads the folder again. Every write reads
just before it changes the file. That read also meets a note that landed
after the first one.

**A delete now checks.** This reverses "Deletes keep their read right
before the remove". The remove reads once more, and stops when the text
moved. A rename ends in the same remove.

**`sameNoteBetween` in `app/src/lib/same-note.ts` decides.** It compares
what the folder held then with what it holds now. One rule serves the
list read, a write and a kept draft.

| The file now holds | Same note? |
| --- | --- |
| The same text | yes |
| Another `created`, or none | no |
| The same `created`, with a second other than zero | yes, unless a rival |
| The same day or minute, and a line of the old note | yes, unless a rival |
| The same day or minute, and none of two or more lines | no |

A rival has the same `created`, and comes in two kinds:

- **A new file** that keeps as many of the old lines as this one. A new
  file that keeps a line of text that this one lost is a rival too. The
  file can be the old note, renamed and edited.
- **Another old note** that left its file, and that shares as many lines
  with this one. It can have taken the name. When its own file only
  changed in place, it must share more lines. Two edits in one read are
  common, and a swap is rare.

With a rival the app cannot tell, so the answer is no. A wrong no closes
the sheet and offers the text. A wrong yes changes another note.

**A line whose box got ticked is still the same line.** A checklist that
another device finishes keeps its sheet open. A box that got unticked
makes another line. A template starts with empty boxes, so a finished
list that starts over can be a new note.

`created` comes from the raw frontmatter, so a value that the schema
refuses elsewhere in the note changes nothing. `09:00` and `09:00:00`
are one time, and both name a minute. Obsidian's date and time field
writes zero seconds for each minute. A title is no line of its own,
because a rename in the app changes it. A kept title still proves the
same note when `created` names a minute. With a plain date it proves
nothing, as the new note has the same name.

Only a read of the vault asks. The app's own write changes the lines of
its own note, and keeps the id.

We rejected these options:

- **`created` alone.** The app writes it to the second. Other tools write
  a day or a minute, so two notes can share one.
- **The count of kept lines alone.** A renamed task that was also edited
  can keep fewer old lines than a new note from its template. The sheet
  then stayed on the new note.
- **A lost property as proof.** Tasks of one day often share a list. A
  task that moved to another list would then close its sheet, when a new
  task joined the old list.
- **Boxes ignored both ways.** A new note from a template would then
  match a finished list.
- **A read of the list before each write.** It reads every note for each
  save. The wrapper reads new files only when the text moved. It reads
  the whole folder only when one of them or an old note could be a rival.
- **An id in each note.** The next section weighs it.

What stays open, and what the user sees:

- SAF has no checked write. The app still overwrites a note that lands
  after the last read and before the write. Nothing tells the user.
- Another device can delete a task or move it out of the task folders. It
  can then make a new one with the same name and `created`. The app reads
  that as an edit in three cases. The two share a line of the note, such
  as a template's, or the old one has a single line. Or both name one
  minute and one title. The sheet stays open and shows the new note's
  values. A save, a tick or a delete changes the new note.
- A new note can have the same text as the task. That happens with
  two tasks fresh from one template that name one day. The app cannot
  tell them apart, wherever the old task went.
- A copy made in Obsidian has the `created` of its source. Another device
  can delete the source and give its name to the copy. The app reads the
  copy as the source with an edit.
- One read can bring a rename and an edit that removes `created`. Or the
  renamed note keeps fewer old lines than the new one. It also has no old
  line of text that the new one lacks. The app then sees no rival.
- An edit elsewhere can close the sheet of the same note. It removes
  `created`, changes its day, or cuts the file short. It changes every
  line of a note that names a day or a minute. Or a copy lands in the
  same read. Or the edit changes a step of a template while a new task
  from that template lands. The app offers the typed text. With nothing
  typed, the sheet closes without a word.
- A file cut short counts as another note. If it counted as the same one,
  the next read would accept any note.
- A drag and a menu change in the list do not use the wrapper yet.

### An id in the note, weighed on 2027-01-02

The rule compares `created` and lines because a note has no id. The
long-term choice is an `id` property that the app writes.

| | Compare, as now | An `id` in the frontmatter |
| --- | --- | --- |
| A note the app made | `created` names its second, which is close to an id | exact |
| A note made in Obsidian | day or minute, plus lines | none, until the app or a template writes one |
| A copy made in Obsidian | a rival while its source exists | the same id twice, so the rule must stay |
| Notes in the vault today | nothing changes | one write for each, or a mix for good |
| LiveSync | no extra traffic | each new id is a file change, and it can meet an edit from the desktop |
| Contracts package | no change | a named property, or `id` lands in a row's `extra` and the export writes it back |

An id settles the open cases only for notes that have one. The notes that
need it are the ones made outside the app, and those lack it. A missing
id and a copied id both need today's comparison, so no code goes away.

**Recommendation: write no id into the notes.** Finish the move to
SQLite instead. ADR `20261214-tasks-live-in-sqlite` gives each row an id.
Obsidian then gets a read-only copy, and this whole rule goes. Ask again
if that move stops, or if the app writes to a wrong note in daily use.
The app should then give an id to the notes it makes and leave old notes
alone. This rule stays for a note without one. The contracts package must
name the property first. The owner decides on a new property in the
notes, and this change adds none.
