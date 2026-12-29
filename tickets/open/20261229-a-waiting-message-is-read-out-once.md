---
title: A screen reader reads a waiting message once
created: 2026-12-29
priority: normal
assignee:
pr:
depends: [20261228-a-failed-save-shows-after-the-sheet-closes]
---

## Spec

The message for text that is not saved hides while a sheet is open.
Closing the sheet mounts it again. A screen reader then reads out the
same alert after every sheet.

Read it out when a save fails, and when the message changes. Stay quiet
when the same message comes back.

## Acceptance

- [ ] A screen reader reads a failed save once.
- [ ] It stays quiet when the same message returns after a sheet.
- [ ] It reads a new failure from behind a sheet when that sheet closes.

## Outcome
