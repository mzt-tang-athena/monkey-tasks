---
title: A deletion that landed asks about a new copy
created: 2026-12-28
priority: low
assignee:
pr:
depends: []
---

## Spec

The Journal can ask for a look that nobody needs. The review of PR #389
found it.

1. Delete `milk` from the 9:00 block.
2. Before the app reads again, another app deletes that line too. It
   also writes `milk` in a block at 23:00.
3. The toast says `Your note changed, so check "milk" at 9:00.`

The 9:00 block already reads as the operator asked. Rule 1 of ADR
`20261127-journal-tap-to-write` holds. `isElsewhere` in `erasedIn`
(`app/src/lib/journal/writing.ts`) counts the new copy, and the app
still asks. The count is there for a line that another app moved. The
message is true, and it costs one tap.

## Acceptance

- [ ] The case above shows no toast, and a test fails before the change.
- [ ] A line that another app moved still gets the question. Or an ADR
      amendment says why it does not.

## Outcome
