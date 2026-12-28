---
name: check-sync-model
description: Model-check the monkey-tasks sync protocol with TLA+ and TLC. Covers the task sync client, the athena tasks server, LiveSync, Obsidian and the note writes. Use before and after any change to app/src/lib/sync, app/src/lib/task-db, the contracts sync core, the note write path (notes.ts, the SAF adapter, the Journal or Inbox save) or the untick rule, and to replay a sync bug report against every order of steps.
---

# Check the sync model

Tests check the orders someone wrote down. TLC checks every order of
steps inside a stated bound. Four TLA+ models describe the sync code.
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
- TLC works out a `LET` again at each use when it asks if a
  fair step can run. `PullArrives` binds its values with
  `\E x \in {value}` instead, so TLC works them out once.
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
| `CellShowsItsNewestChange` | A cell shows its newest acked or unsent change, or a newer refused edit until you drop it |
| `NoRefusedPushHoldsBackOthers` | A refused change never holds back good ones |
| `NoRefusedPushStopsThePull` | A refused push never stops the pull |
| `NoUnreadableChangeHoldsBackOthers` | One unreadable change never stops a pull |
| `NoAcknowledgedLineLost` | A line in the note or LiveSync stays there |
| `NoSavedLineLeavesTheHead` | LiveSync's newest version keeps every saved line |
| `NoLineWrittenTwice` | The app never writes a line the note holds |
| `EveryTypedLineLands` | A typed line reaches the note, through any kill |
| `FileAndDatabaseAgree` | The note and LiveSync agree once writes stop |
| `NoOtherTextGoesUnasked` | A waiting change never takes out another device's text unasked |
| `NoChangeIsForgotten` | A waiting change goes only once the note shows it |
| `UntickKeepsAnEditedNextOccurrence` | Untick keeps a next row edited since the tick |

The user's four rules map onto them. "Keep every acknowledged
edit" is the first three, the two line rules,
`EveryTypedLineLands`, `NoOtherTextGoesUnasked` and
`NoChangeIsForgotten`. "Replicas
converge" is `ReplicasConverge` and `FileAndDatabaseAgree`.
"Never applied twice" is `CellsNeverGoBack`,
`NoChangeRecordedTwice` and `NoLineWrittenTwice`. "A bad change never poisons the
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
| monkey-tasks | `6ceed067` | `app/src` as of this commit |
| contracts | `3c3145e` | Sync core, schemas 0.13.1 |
| app's schemas | 0.13.1 | Same push, pull, Retry, Drop and clock code |
| athena tasks server | schemas 0.11.0 | `oldServer` in the model |
| LiveSync | 1.0.54 | commonlib 0.9.1, per `livesync.md` |

### TaskSync: the task client and the athena server

`models/TaskSync.tla`. Two clients, `phone` and `desk`, sync one
task cell through the server. The phone runs the older app.

| Action | Code |
| --- | --- |
| `YouEditATask` | `writeCells`, `landPulls`, `Clock.tick` in contracts `sync.ts` |
| `AClockJumpsAhead` | `Clock.tick` keeps the larger ms |
| `NewerAppWritesANewField` | A change the old phone cannot read |
| `YouBreakARuleTheServerKeeps` | `writeCells` takes an edit that only the server can see breaks a rule |
| `SyncStarts` | `execute`, `pushPending` in `lib/sync` |
| `ServerTakesAPush` | `recordPush` judges each change |
| `ServerAnswersAPull` | `centralChangesSince` |
| `PushAccepted` | `applyPushResponse`, `markPushedIn`, `keepAcked`, `keepRejected`, `restampPastGuard` |
| `PushRefused` | `pushThenPull` still pulls after a refusal |
| `PullArrives` | `pullChanges`, `applyPull`, `takeRemote`, `landPulls`, `Clock.seen`, `restampPastGuard`. On the web `landPull` hands the page to `land` in the worker |
| `YouRetryAPush`, `YouRetryAPull` | `settle` with `retry`, `retryRejected`, `queueAgain`, `takeRemote` |
| `YouDropAPush`, `YouDropAPull` | `settle` with `drop`, `dropRejected`, `restoreCell`, `landPulls` |
| `TimesOut...` | `call`'s timeout and abort signal |
| `AppIsKilled` | The JS runtime dies, SQLite keeps its data. The next open's `clockOf` takes a new node id |
| `NetworkLosesAMessage` | A request or reply that never lands |
| `ServerCompactsTheFeed` | `compactChanges` |
| `PhoneBacksUp`, `...Restores...` | Android restores `tasks.db`, and `clockOf` takes a new node id |
| `ServerBacksUp`, `...Restores...` | athena restores its database |

A change marked `ahead` carries a stamp from a clock that ran
ahead. The server refuses it. Schemas 0.13.0 judges each change.
The server stores the rest of the batch and names the refused one.
The phone
keeps it unsent. The next reply teaches the phone the offset.
`Heals` then gives each such change a fresh stamp, in its old
order, and clears the lead. The code rewinds to the newest stamp
it knows within the guard. The fresh stamp is then lower than the
old one. The model gives it the next Lamport count instead. Both order
it after every stamp the phone knows, but the model does not check
the code's floor. Under `oldServer`, athena's schemas
0.11.0 refuses the whole batch instead.

A `newer` change is one the old phone cannot read, such as a column
its schema does not know. Schemas 0.13.0 parks it in the `rejected`
table and lands the rest of the pull. The model then leaves it out,
since the phone never applies it. `wholePull` keeps the old path,
where one such change stops the whole pull.

A `rule` change is one the server refuses for a broken rule, such as
a cleared `due` on a quest. The phone cannot see the rule yet, so it
takes the edit. `parked` holds what Settings lists for each device:
refused pushes, refused pulls, and `gone`, the pulls you dropped.
`acked` holds the newest change the server took for each cell. The
row's rules join its cells in the code. The model has one cell, so
`Clashes` stands for them. A cell that shows a device's own refused
edit takes no other device's change. A Retry the device refuses
changes nothing, so the model has no step for it.

`SettledSpec` adds that the user drops every parked change in the end.
The replicas then agree. `mutant-drop-clears-the-cell` keeps the Drop
of schemas 0.13.0, which blanks the cell and lands no dropped pull.

The core has one hole here. The server judges a change stale before it
judges the rule. It then stores an old change that breaks a rule, and
never names it. The phone keeps its value and refuses the server's.
`staleRuleIsStored` models that, and the replicas never agree. The
other checks refuse every `rule` change, so they can check the rest.

The model takes each server request and each SQLite transaction
as one step, as the code runs them. On the web a pull lands in the
database worker, still as one transaction. An edit made meanwhile
waits its turn there, and `forgetClock` makes the page read the
clock again after the pull. A full disk rolls the transaction back,
and `forgetClock` runs then too. To the model that is a reply that
never came: `NetworkLosesAMessage`. A stamp is a Lamport counter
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
| `YouTypeALine` | `keepLine` in `kept-lines.ts` on each key |
| `TheAppReadsAKeptLine` | `keptLines` when the Journal hook mounts |
| `TheNoteAlreadyHoldsTheLine` | `locate` finds the line in the note |
| `TheKeptLineGoes` | `dropLine` once the line lands |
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

A note is a set of lines, and each edit adds one. A second copy
of a line cannot show in the set, so `NoLineWrittenTwice` looks at
the page a write plans on. A merge always succeeds,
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

`kept` holds the lines on disk. Typing puts a line in. It leaves
one step after its bytes land, and a kill can fall between.
`note-sync-kept-line-outlives-a-kill` allows two kills and an
Obsidian edit. Every typed line still lands, and only once.
`mutant-line-in-memory` drops the lines on a kill, as the
app did before. `mutant-blind-restore` writes a kept line without
a look at the note. No action deletes a line here, because a set
holds no order and no copies. `KeptChange` covers those.

### KeptChange: one waiting edit, and other devices

`models/KeptChange.tla`. The note is a list of blocks in order. You
edit the block `9:00 / milk`. The app saves, fails or dies, and other
devices write before the next start. The app keeps no deletion.

| Action | Code |
| --- | --- |
| `YouChangeABlock` | `keepLine` with the block's address |
| `TheSaveStarts` | `store` keeps the line as if the save had failed |
| `TheBytesLand` | The lane's write |
| `TheSaveReportsAnError` | `afterReadingBack` stores `readBack` |
| `TheAppStarts` | `locate` and `mayUndoAnotherWriter` |
| `FoundAt` | `findUnchanged` in `address.ts` |
| `YouAnswer` | Retry or Dismiss on the toast |
| `AnotherDevice...` | LiveSync brings one change of another device |

`by` says who wrote a block. The app cannot see it. A rule breaks when
a start takes out a text that only other devices hold. Another device
can change a block and then put it back. That counts as no change,
unless the app has saved or asked since. `kept-change-meets-other-devices` allows two
outside changes and two kills. `kept-change-meets-two-kills` allows
four kills.

`mutant-start-trusts-the-old-block` is a bug of the review of PR 386.
It saves again after a kill hid the result.
`mutant-start-forgets-it-asked` and
`mutant-one-neighbour-is-enough` each drop one part of the rule.

The same rule holds when the app sends a failed line again in one run.
The model shows only the start.

### RepeatSync: the untick rule across two devices

`models/RepeatSync.tla`. `YouTickTheRepeat` is `tickTask`.
`YouUntickTheRepeat` is `untickTask` and its `stampedAfter` look.
Push and pull are whole-state merges, since TaskSync covers their
faults.

## Bounds and what stays out

- One task cell, two clients, one compaction. `task-sync`
  allows two edits and one fault. `--deep` allows two
  faults, or three edits.
- `task-sync-ahead-heals` checks every rule with one clock
  jump ahead and no compaction.
- `task-sync-refused-edit` allows three edits, two of them
  refused, two Retries and no fault. `--deep` adds a check
  with two edits, one refused, and one fault. Neither compacts.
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
  a time. A refused change costs only itself.
- A pull brings every change in one step. The code asks for
  pages of 500, and each page moves the cursor. A rule that
  needs a cell from the next page parks a good change. Retry
  lands it.
- Also out: Retry or Drop of a change the phone cannot read,
  and the migration that fills `acked`.
- A pass covers these bounds only, not every number of
  edits.

## Findings at the sync commits

| Check | Ticket |
| --- | --- |
| `finding-ahead-stamp-holds-back-the-batch` | Fixed by `20261226-the-app-adopts-schemas-0-13`. `mutant-no-restamp` keeps a lead that never heals |
| `finding-old-server-holds-back-the-batch` | Open until athena's tasks server takes schemas 0.13.0 |
| `finding-ahead-stamp-stops-the-pull` | Fixed by `20261224-a-refused-push-still-pulls`, checked on `oldServer`. `mutant-refusal-skips-the-pull` keeps the old path |
| `finding-newer-field-stops-the-pull` | Fixed by `20261226-the-app-adopts-schemas-0-13`. `mutant-unreadable-stops-the-pull` keeps the old path |
| `task-sync-refused-edit` | Fixed by `20261227-the-app-adopts-schemas-0-13-1`. `mutant-drop-clears-the-cell` keeps the old Drop |
| `finding-torn-note-stays-torn` | Fixed by `20261224-a-torn-note-write-heals`, now a regression check. `mutant-blind-heal` keeps its heal with no check |
| `finding-livesync-saves-a-half-written-note` | Same ticket. The next save heals it |
| `finding-untick-removes-an-edited-next` | `20261224-untick-keeps-an-edited-next-row` |
| `finding-restored-phone-never-catches-up` | Fixed by `20261224-a-restored-phone-catches-up`. `mutant-node-kept-on-open` keeps the old node id |
| `finding-server-restore-loses-pushed-edits` | `20261224-a-server-restore-resends-edits` |
| `finding-stale-rule-change-splits-the-replicas` | Contracts `20261226-a-pull-takes-what-the-server-holds`, cause 2 |
| `finding-note-check-write-gap` | ADR `20261210-how-the-app-writes-the-vault` accepts it |
| `finding-livesync-replay-gap` | Inside LiveSync, see below |
| `finding-old-text-back-beside-a-rewritten-block` | ADR `20261227-a-journal-line-is-kept-until-it-lands` accepts it. It takes three outside changes |

LiveSync checks the file again just before it writes, so its gap
is a few awaits long. The app cannot close it. The app can only
read a note back after LiveSync settles.
