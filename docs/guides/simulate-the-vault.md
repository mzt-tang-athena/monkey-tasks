# Simulate the vault

This guide runs the app's real Journal and Inbox write paths against a
vault that other apps write to. It reproduces the clobber bugs on
demand.

## Why it exists

The fake SAF in `app/src/testing/fake-saf.ts` is atomic and
synchronous. The real write is not. `adapters/saf.ts` truncates, then
writes, and Obsidian or LiveSync can write the same note between any
two calls. The simulation puts a gate in front of every provider call.
A seeded scheduler decides which writer moves next.

## What runs

- The app side is real: `editNote` for the Journal, `saveInboxNote`
  and `loadInbox` for the Inbox, `writeNoteIfUnchanged`, the lane and
  `safAdapter`.
- Only the document provider is fake. `sim-saf.ts` wraps `fake-saf.ts`
  with one gate per call: `read`, `list`, `makeFolder`, `create`,
  `truncate`, `bytes` and `delete`.
- The scheduler holds the app at each gate. Releasing a gate runs the
  call. A step is one released gate, or one outside writer's move.
- A kill drops the held gate and resets the lane. The abandoned job
  never runs another line, as on a phone.
- No sleeps. After a step the scheduler waits for the app to reach
  its next gate or end its turn. Either one wakes it at once.
- A turn of the event loop settles every promise the app can reach.
  When one passes with no wake, the scheduler waits another. After 64
  it fails: the app is waiting on something outside the sim.

## Run it

```bash
cd app
npx vitest run --project unit src/testing/vault-sim
```

`make ci` runs it with the rest of vitest. The work has a fixed
budget. Each sweep runs 300 seeds of at most 400 steps. The file
finishes in about a second.

A failure prints the seed, the invariant and every step:

```text
seed 2: NoAcknowledgedLineLost (obsidian-1) at step 15
  1. AppOpensThePage
  ...
  12. YouEditInObsidian(obsidian-1)
  13. YouEditInObsidian(obsidian-2)
  14. SafTruncatesTheNote
  15. SafWritesTheBytes
```

To replay it, call `simulate({ seed: 2 })` again, or pass the printed
steps as the second argument: `simulate(config, trace)`. A test file
gets `simulate` from `createSimulator(safAdapter)`, because only a test
may import the adapter. The step names follow the TLA+ model in
`.claude/skills/check-sync-model`. A model trace needs mapping first.
The sim has extra list and read steps, and a stale page throws
`NoteChangedError`, so the app reopens the page.

## The writers

Step names follow `NoteSync.tla`.

| Writer | Steps |
| --- | --- |
| App | `AppOpensThePage`, `YouTypeALine(l)`, `TheLaneChecksTheNote`, `SafTruncatesTheNote`, `SafWritesTheBytes`, `TheAppIsKilled` |
| Obsidian | `YouEditInObsidian(l)`, `YouDeleteInObsidian(l)`, `YouCreateTheNoteInObsidian` |
| Desktop | `YouEditOnTheDesktop(l)` |
| LiveSync | `LiveSyncSavesTheFile`, `LiveSyncChecksAnIncomingVersion`, `LiveSyncWritesTheFile`, `LiveSyncMergesAConflict` |

The app also has steps the model folds away: `AppListsTheFolder`,
`TheLaneFindsTheNote`, `SafCreatesTheNote`, `SafMakesTheFolder`,
`AppReadsThePage` and `SafDeletesTheNote`. `YouDeleteInObsidian` and
`YouCreateTheNoteInObsidian` are not in the model.

`atomicWriters: ["app"]` collapses a save into one step.
`atomicWriters: ["livesync"]` collapses LiveSync's replay into one
step, as `AtomicWriters` does in the model.

## The invariants

The scheduler checks them after each step that finds the app between
jobs. A state torn in the middle of a save counts only when a kill
leaves it. It checks once more when no step remains. The
checks read lines, not bytes: a changed line ending or blank line goes
unseen.

| Invariant | Holds when |
| --- | --- |
| `NoAcknowledgedLineLost` | a line the app saved or Obsidian wrote is in the file, or in a LiveSync head |
| `NoDeletedLineBack` | a line deleted in Obsidian stays out of the file |
| `NoUntouchedLineChanged` | every line the note started with is still there, and the end holds no other line |
| `NoDuplicateNote` | the folder holds one file for the note, with no `(1)` copy |
| `NoDuplicateLine` | no line a writer adds appears twice |

## Known gaps

Seven tests assert a violation today, because the code has one of
three bugs:

- `writeNoteIfUnchanged` reads, then writes. A writer that lands
  between the last read and the truncate loses its line.
- A kill between the truncate and the bytes leaves a torn note.
- A LiveSync replay writes a whole older file over a newer one.

When the one note edit primitive lands, flip each to expect no
violation. The controls beside them already do: with every writer
atomic, 300 seeds find nothing.

## Add a writer

1. Write a function in `simulation.ts` next to `obsidianOptions` that
   returns the writer's enabled steps. Each step is
   `{ actor, name, run }`. Give it a name from the model when one
   fits, and make `run` change the vault through `sim.saf.put`.
2. Call it in the step list in `simulate`, so the scheduler offers it.
3. If the writer adds lines, record them in `acked` and `typed` when
   it writes, and add them to `allowed` and `everyLine`.
4. Add a config field for its lines, and a test that finds a seed.
   Use `firstViolation` to search and assert the trace order that
   shows the clobber.
5. Pin the clobber with a scripted trace, so the test reads without
   the seed.

To add a surface, add a `Surface` in `surfaces.ts`. It names the
note's path and how a line renders. It also says how the page opens
and how a save runs through the real write path.

## Generated notes

`initial` takes any object with a `text` string, so a note from
`app/src/testing/note-arbitraries.ts` fits once that file lands:

```ts
simulate({ seed, initial: fc.sample(noteArb, 1)[0] });
```

The fake provider decodes with `TextDecoder`, which drops a leading
byte order mark. A note that starts with one loses it in the fake, not
in the app.

## Limits

- One simulation runs at a time. It uses the shared provider
  `sharedSimSaf`, which the test file mocks.
- The app is one sequential actor, as the model has it. The lane and
  the read gate make the real app sequential for a note.
- A Journal block edit and an Inbox create are not scheduled yet.
