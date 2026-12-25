---
title: Journal blocks get a stable address
created: 2026-12-21
priority: normal
assignee: work-laptop
pr: 378
depends: []
---

## Spec

`planEdit` in `app/src/lib/journal/format.ts:506-510` finds a block
by its ordinal and its time. Two blocks can share a time, and an
outside block above shifts every ordinal.

Today the strict "note must equal page" guard hides this, because any
change refuses the save. A merge that lets outside changes through
would edit the wrong block.

- Pick an address that survives an outside insert above and a
  duplicate time. It adds no markup the operator does not want.
- Record the choice and the rejected options in the Journal ADR.

## Acceptance

- [x] A test with a block inserted above edits the right block.
- [x] A test with two blocks at one time edits the right block.
- [x] A missing block returns "stale", as today.

## Outcome

A block edit now carries a `BlockAddress`: the page's block with the
blocks above and below it. `findBlock` in
`app/src/lib/journal/address.ts` finds it in the note `planEdit` runs
on. A block whose lines are its own matches by its lines. Otherwise
the page's blocks map onto the note's with the matcher the kept page
order already used. A leftover block now pairs with the same-time
block that shares the most lines. No match, or a match that reads
differently while a copy still stands, is stale.

- `format.test.ts`: a 9:00 block lands above two 9:00 blocks. Other
  cases cover an edited block, a deleted block and copies.
- `address.test.ts`: fast-check properties on the note arbitraries.
  An outside writer inserts, deletes, replaces and moves blocks.
- `vault-sim/block-address.test.ts`: a save through the lane after
  another writer. It writes what the edit addressed on the changed
  note writes.
- The fake SAF now keeps a byte order mark, as a provider does.
- The choice and five rejected options are in ADR
  `20261127-journal-tap-to-write`, amendment 2026-12-25.

After the laptop reviews, the matcher reads lines in NFC. A save takes
a changed block only when it shares a line and nothing is as near. An
open line now holds the address it
opened on. It follows its block with `findBlock`. This removes
`nextTarget`, which wrote into a new block at its minute above.

The third review showed that two outside edits can fake one. The save
now takes its block only when the note holds it byte for byte. One
outside edit that explains the note also counts. Any other save stops
and keeps the typed text. `address-writers.test.ts` checks each found block against
an equally short outside history, ported from the reviewer's search.

`editNote` still refuses a changed note. Ticket
`20261221-one-note-edit-primitive` lifts that.
