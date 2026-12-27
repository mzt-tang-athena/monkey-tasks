---
title: The Journal question names the erased line
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

The question in the Journal toast can name the wrong line. The review of
PR #386 found both cases.

- Erase one line of a block that holds two. When the app must ask, the
  toast names the line that stays. `lineToName` in
  `app/src/lib/journal/writing.ts` reads only the text in the field.
- A deletion that waits counts in "and 1 more". The operator cannot tell
  that the other line is one the app still has to delete.

## Acceptance

- [ ] A question about a part-erase names the line the operator erased.
      A test fails before the change.
- [ ] The count says when a waiting line is a deletion. Or an ADR
      amendment says why it does not.

## Outcome
