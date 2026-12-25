---
title: A save drops every plan for its note
created: 2026-12-25
priority: low
assignee:
pr:
depends: []
---

## Spec

A plan file the old code left under a spelled uri can outlive a later
save. `dropPlannedWrite` in `app/src/lib/vault/planned-writes.ts`
deletes only the plan at the note's key. The heal moves an old plan to
that key at start. The move never happens when the plan will not read,
or when the move fails. A later save then leaves the old plan in
place. The next start can write it over the saved note.

A save under the plan's own spelling deletes it, as on `main`. A
save under another spelling leaves it. `main` had that case before
PR #380. Found in the review of that PR.

A save should delete every plan for its note. The heal writes through
the same save path. It must not delete a plan it has not healed yet.

## Acceptance

- [ ] A plan that will not read at the first start is not written
  over a later save under another spelling. A test on the fake SAF
  provider fails before the change.
- [ ] A tie still keeps the plan the note is a torn copy of.

## Outcome
