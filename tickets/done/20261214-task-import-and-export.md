---
title: Contracts import the vault into rows and export rows to notes
created: 2026-12-14
priority: high
assignee: omp
pr: 308
depends: [20261214-contracts-task-sync-core]
---

## Spec
The spike imports 107 live notes with 0 failures and exports
them back with every field and body equal. Make that the tested
contract.

- Import reads by `kind`, in any folder. It never writes.
- Ids hash the note's path. Two imports merge and never double.
- A link with no target stays in `extra`. Five exist today.
- Export writes `Tasks/`, `Tasks/Lists/` and `Deeds/` with the same
  file names, so every wikilink still resolves. 20 notes in Journal,
  Notes, References and Agents make 41 links to deeds. Deeds join
  the copy with the deeds ticket.
- Export puts a `generated` marker in each note, and says "read only".
- Run the import on a copy of the live vault. Count and list notes
  that fail.

## Acceptance
- [x] Round trip of the 107 live notes: fields and bodies equal
- [x] Import twice gives the same rows
- [x] Each failing note lists with its error

## Outcome
Contracts PR 35, released as v0.10.0.

- Import reads by `kind`, in any folder. It never writes.
- Ids hash the note's path. A repeat's next note takes the id that
  `nextRepeatId` gives, so untick finds it.
- The limit: change a repeat's due in the notes, rerun the import, and
  it adds a second row. Contracts ADR `20261215-import-row-ids` has
  the reasons.
- The reader skips `Templates/`, `90-Templates/`, `Archive/` and hidden
  folders. The task and deed templates have a `kind` and fail the schema.
- `exportNotes` and `writeExport` write `Tasks/`, `Tasks/Lists/` and
  `Deeds/` with the same file names. A `generated` marker says read only
  and holds a hash, so the write can log a hand edit. Contracts ADR
  `20261215-generated-copy-marker`.
- Live vault, read only: 107 work notes and 1 list, 0 failures. Fields
  and bodies equal. A second import writes 0 cells. 5 links with no
  target stay in `extra`.
- Next for `athena-tasks-server`: read files with `readNoteFiles`,
  run `importNotes` once, and pass `adopt: true` on the first
  `writeExport`. Later runs log `edited` and `unmarked`. Pass the whole
  vault to the import. A link resolves only inside the batch.
- Next for `task-db-in-the-app`: the main entry holds the import and
  export code, and `./vault` is Node only. The app can use the first.
- The copy writes `Tasks/` and `Deeds/`. The vocabulary says those
  folders retire into `Dock/`. The deeds ticket settles it.
