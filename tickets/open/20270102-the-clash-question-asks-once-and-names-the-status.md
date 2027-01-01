---
title: The clash question asks once and names the status
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

The question about a clash can promise one thing and then ask again. It
can also leave out a status that it writes.

**It asks twice.** Open a deed. The other device finishes it. Rename it,
and the banner says so. With the banner up, pick
`Someday`. The banner says `Keep mine saves your other changes`. Tap
`Keep mine`. Nothing saves. The banner comes back with no rows and only
`Use theirs`, and `Use theirs` then saves the name. A test on the sheet's
session gave this result.

`stillClashes` in `app/src/features/task-editor/lib/session.ts` starts no
save for the picked status, so the save that `Keep mine` starts meets it
for the first time.

**It leaves out a status.** When `Keep mine` reopens a finished task as a
deed, the rows show `Kind` and `State`. The note also gets `Backlog` or
the picked status, and no row names it. `SHOWN` in
`app/src/features/task-editor/lib/clash.ts` puts the status beside the
kind only for a closed task, and `isToldByKind` drops the status row.

## Acceptance

- [ ] One tap on `Keep mine` saves the name in the first case
- [ ] The banner names every status that a button writes
- [ ] `clash-rule.test.ts` makes a status picked while the banner shows
- [ ] The tests fail on main

## Outcome

(filled in before moving to done/)
