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

- [ ] A test with a block inserted above edits the right block.
- [ ] A test with two blocks at one time edits the right block.
- [ ] A missing block returns "stale", as today.

## Outcome
