---
title: A torn note write heals before LiveSync spreads it
created: 2026-12-24
priority: high
assignee: work-laptop
pr: 368
depends: []
---

## Spec

Found by the sync model, checks `finding-torn-note-stays-torn` and
`finding-livesync-saves-a-half-written-note` in
`.claude/skills/check-sync-model`.

`write` in `app/src/lib/vault/adapters/saf.ts` truncates the note,
then writes the new bytes. ADR 0045 accepts that a kill between the
two leaves a short note. The model shows what happens next:

1. The app's lane checks the note and truncates it.
2. The app dies before the bytes land.
3. LiveSync sees a file that differs from its last version. It
   saves the short note as the newest version, with no conflict
   check.
4. The desktop gets the short note. The lines live on only in
   LiveSync's history.

Nothing repairs it. The next save reads the short note as the truth,
and the Journal page shows it. This holds for the Journal, the
Inbox, and task notes until tasks move to SQLite.

LiveSync can also read the note between the truncate and the bytes,
with no kill. The desktop then shows an empty note until LiveSync
saves the whole note. The model finds no lasting loss on that path,
and this fix leaves it open.

A fix keeps the planned text until the write is whole, as the press
file does for a press:

- Write the planned text to a file in app storage first.
- Truncate and write the note.
- Drop the planned text once the note reads back whole.
- At start, rewrite a note whose planned text is still there.

## Acceptance

- [x] A kill between the truncate and the write leaves a note that
  the next start makes whole.
- [x] A test kills the write between the truncate and the bytes,
  and the restart heals the note.
- [x] `NoteSync.tla` models the heal at start, and
  `finding-torn-note-stays-torn` passes with its expectation flipped.

## Outcome

PR #368. The SAF `write` keeps its planned text in the app's folder
before it truncates the note. `heal-start.ts` runs `healTornNotes` in
the lane at each start, before any press. It rewrites a note that
holds only the start of its plan, and keeps any other text.

- `saf.test.ts` kills the write on the fake provider at four points.
  They are before the bytes, part way, inside a character and during
  the plan's move. `heal-start.test.ts` heals through the real lane.
- `NoteSync.tla` gains `plan` and `TheAppHealsAtStart`.
  `finding-torn-note-stays-torn` now passes and guards the fix.
- `finding-livesync-saves-a-half-written-note` stays open, as the
  Spec says.
- ADR `20261210-how-the-app-writes-the-vault` and ADR 0045 carry a
  dated amendment. `write-paths.md` lists the gaps left.
- The proof on a phone needs athena: `make test-heavy
  test-android-port`, then an APK kill test during a Journal save.
