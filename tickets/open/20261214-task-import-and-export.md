---
title: Contracts import the vault into rows and export rows to notes
created: 2026-12-14
priority: high
assignee:
pr:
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
- [ ] Round trip of the 107 live notes: fields and bodies equal
- [ ] Import twice gives the same rows
- [ ] Each failing note lists with its error

## Outcome
(filled in before moving to done/)
