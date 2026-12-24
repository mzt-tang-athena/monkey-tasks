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

- [ ] A kill between the truncate and the write leaves a note that
  the next start makes whole.
- [ ] A test kills the write between the truncate and the bytes,
  and the restart heals the note.
- [ ] `NoteSync.tla` models the heal at start, and
  `finding-torn-note-stays-torn` passes with its expectation flipped.

## Outcome
