---
title: A waiting Journal line tells on any first page
created: 2026-12-29
priority: normal
assignee:
pr:
depends: [20261228-a-failed-save-shows-after-the-sheet-closes]
---

## Spec

A Journal line that did not save waits in a file. The Journal tab saves it
again when the app starts. A start straight on Settings or on an Inbox
note has no tabs. Nothing saves the line there, and nothing says so. A web
reload on those pages does this. A normal start on Android does not.

The page that writes the line also owns its saves. Move the saves of
waiting lines above the screens, beside `SendsProvider`.

## Acceptance

- [ ] A start on Settings saves a waiting line again.
- [ ] A failure there shows its message with Retry.
- [ ] The Journal tab no longer needs its own `lazy` rule.

## Outcome
