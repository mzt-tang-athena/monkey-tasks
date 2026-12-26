---
title: The Journal queue rules have tests
created: 2026-12-27
priority: normal
assignee: work-laptop
pr: 386
depends: []
---

## Spec

Four rules of the save queue in `use-journal-writing.ts` have no test.
The review of PR #385 broke each one, and all 363 tests passed.

- A save that throws never stops the saves behind it.
- A save that waits its turn reads the note only once the vault is idle.
- Retry during a save of the same text saves again when that save fails.
- A late answer to an old close never closes a line that is in use.

## Acceptance

- [ ] Each rule has a test that fails without the rule.

## Outcome
