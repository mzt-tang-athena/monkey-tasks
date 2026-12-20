---
title: The reorder spec's sort press never lands
created: 2026-12-10
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

`app/e2e/specs/reorder.spec.ts:282` timed out at 30 s on CI for
PR #295, run 48660169483, attempt 1. A rerun passed. The step
`press(page, sort list)` never dispatched, and the radio click
after it started only after the timeout.

The PR #296 lane found it has a different cause from the Journal
link flake.

- Reproduce it locally with `--repeat-each` and parallel workers.
  Record the rate. Never raise a timeout.
- Find what sits under the press when it fails, and why.
- If the app is at fault, a user can hit it too. Fix the app.

## Acceptance

- [ ] A recorded failure rate before the fix.
- [ ] The cause, from runtime evidence.
- [ ] Zero failures in the same run of at least 200 after.

## Outcome
