---
title: The launch waits have bounds and tests
created: 2026-12-28
priority: normal
assignee: unassigned
pr:
depends: []
---

## Spec

The PR 396 review left these. None of them lets a wrong file pass.

- `android-launch.sh` waits for boot after the root check with no limit.
  A device lost there holds the lock. `main` has the same loop.
- The smoke shows the last two lines of a failed launch. That cuts off
  the uid when the device never returns. The saved file has it.
- No test fails when the root poll loses its `timeout 10`, so an `id -u`
  that hangs needs one.
- No test fails when the file wait's 20 s default changes.
- One smoke run counted 17 task notes after the delete, where the others
  counted 16. The check passed mid-delete.

## Acceptance

- [ ] The boot wait after the root check has a limit and says so
- [ ] A failed launch shows its whole reason in the smoke log
- [ ] A test fails without the poll's timeout, and one pins the default
- [ ] The delete check waits for every completed note to go

## Outcome

(filled in before moving to done/)
