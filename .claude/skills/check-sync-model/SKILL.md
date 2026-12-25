---
name: check-sync-model
description: Model-check the monkey-tasks sync protocol with TLA+ and TLC. Covers the task sync client, the athena tasks server, LiveSync, Obsidian and the note writes. Use before and after any change to app/src/lib/sync, app/src/lib/task-db, the contracts sync core, the note write path (notes.ts, the SAF adapter, the Journal or Inbox save) or the untick rule, and to replay a sync bug report against every order of steps.
---

# Check the sync model

Tests check the orders someone wrote down. TLC checks every order of
steps inside a stated bound. Three TLA+ models describe the sync code.
Each check runs TLC on one model with one config. It then compares the
result with the one `checks/expected.txt` names.

## Run it

From the repo root:

```bash
make check-sync-model
.claude/skills/check-sync-model/scripts/check.sh --deep
.claude/skills/check-sync-model/scripts/check.sh --keep /tmp/tlc task-sync
```

- The first line is what CI runs, in the `code` job.
- `--deep` adds wider bounds. Run it on any change to a
  covered file. It takes a few minutes.
- `--keep DIR` keeps each TLC output. Name checks to run
  only those.
- The script fetches `tla2tools.jar` 1.7.4 and checks its
  SHA-256. It uses `java` from `PATH`, then `mise`.
- Exit 0 means every check matched. Exit 1 keeps the TLC
  output and prints its folder.

Replay the findings on the real client and core:

```bash
cd app && npx vitest run --config ../.claude/skills/check-sync-model/replays/vitest.config.mts
```

The replay of an open finding asserts today's broken behavior.
It fails once a fix lands, which is the cue to update the model.
The fix then flips the replay to assert the fixed behavior. It
stays as a regression test.

## What each property promises

| Property | Plain promise |
| --- | --- |
| `AckedEditsAreStored` | An edit marked pushed is on the server |
| `EveryLocalEditLands` | A local edit always beats the value it replaced |
| `EveryEditReachesTheServer` | Every edit reaches the server once faults stop |
| `CellsNeverGoBack` | No replica takes an older value, even on a replay |
| `NoChangeRecordedTwice` | The feed holds each change once |
| `ReplicasConverge` | Phone, desk and server agree once writes stop |
| `NoRefusedPushHoldsBackOthers` | A refused change never holds back good ones |
| `NoRefusedPushStopsThePull` | A refused push never stops the pull |
| `NoUnreadableChangeHoldsBackOthers` | One unreadable change never stops a pull |
| `NoAcknowledgedLineLost` | A line in the note or LiveSync stays there |
| `NoSavedLineLeavesTheHead` | LiveSync's newest version keeps every saved line |
| `FileAndDatabaseAgree` | The note and LiveSync agree once writes stop |
| `UntickKeepsAnEditedNextOccurrence` | Untick keeps a next row edited since the tick |

The user's four rules map onto them. "Keep every acknowledged
edit" is the first three and the two line rules. "Replicas
converge" is `ReplicasConverge` and `FileAndDatabaseAgree`.
"Never applied twice" is `CellsNeverGoBack` and
`NoChangeRecordedTwice`. "A bad change never poisons the
queue" is the three `No...HoldsBack` and `StopsThePull`
rules.

## Read a result

Read every result with pstack's `/statechart` skill. Point it at
the model and the check's config. It shows each broken rule's
shortest path in plain words, and charts the states when the check
passes. Without pstack, read the `State N:` lines in the TLC
output that `--keep` saves.

A mismatch is one of three things:

- **A code change broke a promise.** The check expected
  `pass` and got a property. Replay the path on the code.
- **A fix landed.** A `finding-*` check now passes, or its
  replay fails. Change its line in `expected.txt` to `pass`.
- **The model drifted.** The path names a step the code
  cannot take. Fix the model, never the expectation.

Replay each new path on the real code before you call it a
bug. Copy a test in `replays/` and drive the same steps.

## When a change needs a model change

Each model action stands for one piece of code. The tables below
name them. A diff that touches a listed function needs a look:

1. Read the actions mapped to that function.
2. If the code now takes a step the action does not, or
   skips one it takes, change the action.
3. Run `check.sh --deep` and the replays.
4. Move the sync commits below forward, then commit.

A change that touches none of the listed code needs nothing.
A new writer, a new message, or a new way to fail needs a new
action. Add a `finding-*` check when it breaks a promise.

The athena tasks server lives in athena-infra. The model assumes
its push and pull handlers call `recordPush` and
`centralChangesSince` in one step each, as `fake-athena.ts` does.
A change to those handlers needs the same look.

Sync commits, where a reader last confirmed the models match
the code:

| Repo | Commit | Note |
| --- | --- | --- |
| monkey-tasks | `dfbd8d1b` | `app/src` as of this commit |
| contracts | `2f1b42d` | Sync core, schemas 0.12.0 |
| app's schemas | 0.10.0 | Same push, pull and clock code |
| LiveSync | 1.0.54 | commonlib 0.9.1, per `livesync.md` |

### TaskSync: the task client and the athena server

`models/TaskSync.tla`. Two clients, `phone` and `desk`, sync one
task cell through the server. The phone runs the older app.

| Action | Code |
| --- | --- |
| `YouEditATask` | `writeCells`, `Clock.tick` in contracts `sync.ts` |
| `AClockJumpsAhead` | `Clock.tick` keeps the larger ms |
| `NewerAppWritesANewField` | A change the old phone cannot read |
| `SyncStarts` | `execute`, `pushPending` in `lib/sync` |
| `ServerTakesAPush` | `recordPush`, `checkStampAhead` |
| `ServerAnswersAPull` | `centralChangesSince` |
| `PushAccepted` | `applyPushResponse`, `markPushedIn` |
| `PushRefused` | `pushThenPull` still pulls after a refusal |
| `PullArrives` | `pullChanges`, `applyPull`, `Clock.seen` |
| `TimesOut...` | `call`'s timeout and abort signal |
| `AppIsKilled` | The JS runtime dies, SQLite keeps its data. The next open's `clockOf` takes a new node id |
| `NetworkLosesAMessage` | A request or reply that never lands |
| `ServerCompactsTheFeed` | `compactChanges` |
| `PhoneBacksUp`, `...Restores...` | Android restores `tasks.db`, and `clockOf` takes a new node id |
| `ServerBacksUp`, `...Restores...` | athena restores its database |

A change marked `ahead` stands for any change the server refuses.
That is a stamp over a day ahead, or a broken cell rule in
`applyCell`. Either throws and refuses the whole batch. A `newer`
change is one the old phone cannot apply. Its column is unknown to
`change.parse`, or it breaks a cell rule in that phone's `applyCell`.
Schemas 0.10.0 checks fewer cell rules than 0.12.0, so the two
versions refuse different changes.

The model takes each server request and each SQLite transaction
as one step, as the code runs them. A stamp is a Lamport counter
plus the node rank. A restore keeps the clock, because the wall
clock has moved on. Each change also carries `gen`, which open of
the database made it. A pull leaves out only the changes of its
own node and `gen`. Every run pushes, then pulls. The timer's
push-only run is a full run whose pull never comes back. The
`Variant` constant names a broken copy of one check, for the
`mutant-*` checks.

### NoteSync: the app, Obsidian and LiveSync on one note

`models/NoteSync.tla`. The app, Obsidian on the phone, LiveSync and
the desktop all write one Journal or Inbox note. Task notes take the
same path until tasks move to SQLite.

| Action | Code |
| --- | --- |
| `AppOpensThePage` | The page reads the note it shows |
| `TheLaneChecksTheNote` | `writeNoteIfUnchanged` reads and compares |
| `SafTruncatesTheNote` | `write` in `adapters/saf.ts` opens "wt" |
| `SafWritesTheBytes` | `writeBytes` in the same function |
| `TheAppIsKilled` | A kill between those two steps |
| `TheAppHealsAtStart` | `healTornNotes` from `heal-start.ts` reads the note |
| `TheHealChecksTheNote` | `writeNoteIfUnchanged` in the heal |
| `YouEditInObsidian` | Obsidian saves the note |
| `LiveSyncSavesTheFile` | `storeFileToDB` on the last written base |
| `LiveSyncChecksAnIncomingVersion` | `preserveUnsyncedStorageAsConflict` |
| `LiveSyncWritesTheFile` | `commitIncomingStorageWrite` |
| `LiveSyncMergesAConflict` | `tryAutoMergeSensibly`, a three-way merge |
| `YouEditOnTheDesktop` | The desktop adds a version |

A note is a set of lines, and each edit adds one. The model
cannot see a duplicated line. A merge always succeeds,
which is LiveSync's best case. `AtomicWriters` makes a writer's
check and write one step. `note-sync-atomic-writes` passes with
both atomic, so the line rules can hold. `note-sync-app-alone-heals`
passes with no kill. `plan` is the planned text the lane keeps from
its check until the bytes land. `finding-torn-note-stays-torn` now
passes, because the next start writes the plan over a torn note.
The heal reads, then checks and writes like the lane. `Spec` cannot
tell it from a heal that skips the check. Only a torn note has a
plan, and only a split writer tears one. That split lane has its
own check-write gap, which `finding-note-check-write-gap` shows.

`HealRaceSpec` closes the other gaps with `OthersWaitForTheAppWrite`.
No other writer adds a line from the app's check to its bytes. None
adds one to an empty note. LiveSync adds no version while a plan
waits. The heal's read-to-check gap is the one left.
`note-sync-heal-races-an-edit` passes there. `mutant-blind-heal`
sets `Variant` to `"blindHeal"`, a heal that skips its check. An
Obsidian edit lands between the heal's read and its write, the
write clobbers it, and `FileAndDatabaseAgree` fails. Its path needs
a kill after the lane's check and before the cut. That leaves a
whole note with a plan, which the heal reads as torn. A note the
cut emptied takes no edit under this spec.

### RepeatSync: the untick rule across two devices

`models/RepeatSync.tla`. `YouTickTheRepeat` is `tickTask`.
`YouUntickTheRepeat` is `untickTask` and its `stampedAfter` look.
Push and pull are whole-state merges, since TaskSync covers their
faults.

## Bounds and what stays out

- One task cell, two clients, one compaction. `task-sync`
  allows two edits and one fault. `--deep` allows two
  faults, or three edits.
- Cells merge on their own in the code, so one cell covers
  every cell's order.
- Each fault draws from one budget: a lost message, a
  duplicate request, a slow server or a kill.
- Out of scope: the screens and the headless press's ten
  second budget.
- Also out: a clock behind the server, and athena's read
  only markdown copy.
- Also out: a clock less than a day ahead. The server takes
  it, and it beats later edits until real time catches up.
- A batch holds every unsent change. The code sends 500 at
  a time, so a refused change holds back its own batch.
- A pass covers these bounds only, not every number of
  edits.

## Findings at the sync commits

| Check | Ticket |
| --- | --- |
| `finding-ahead-stamp-holds-back-the-batch` | `20261221-sync-client-survives-a-bad-change`, contracts `20261221-sync-survives-a-bad-change` |
| `finding-ahead-stamp-stops-the-pull` | Fixed by `20261224-a-refused-push-still-pulls`. `mutant-refusal-skips-the-pull` keeps the old path |
| `finding-newer-field-stops-the-pull` | `20261221-sync-client-survives-a-bad-change` |
| `finding-torn-note-stays-torn` | Fixed by `20261224-a-torn-note-write-heals`, now a regression check. `mutant-blind-heal` keeps its heal with no check |
| `finding-livesync-saves-a-half-written-note` | Same ticket. The next save heals it |
| `finding-untick-removes-an-edited-next` | `20261224-untick-keeps-an-edited-next-row` |
| `finding-restored-phone-never-catches-up` | Fixed by `20261224-a-restored-phone-catches-up`. `mutant-node-kept-on-open` keeps the old node id |
| `finding-server-restore-loses-pushed-edits` | `20261224-a-server-restore-resends-edits` |
| `finding-note-check-write-gap` | ADR `20261210-how-the-app-writes-the-vault` accepts it |
| `finding-livesync-replay-gap` | Inside LiveSync, see below |

LiveSync checks the file again just before it writes, so its gap
is a few awaits long. The app cannot close it. The app can only
read a note back after LiveSync settles.
