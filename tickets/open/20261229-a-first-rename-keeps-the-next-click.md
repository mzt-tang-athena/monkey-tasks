---
title: A first rename on the web keeps the next click
created: 2026-12-29
priority: low
assignee:
pr:
depends: []
---

## Spec

On the web, the first rename of a session opens a browser alert. It opens
on mouse down, when the name field loses focus. The browser then drops
the click that caused it. A user who types a name and clicks Close sees
the alert, and the sheet stays open.

`drafts.spec.ts` closes the sheet with Escape to avoid this.

## Acceptance

- [ ] One click on Close after a first rename closes the sheet.
- [ ] The notice about renames still shows once.
- [ ] `drafts.spec.ts` clicks Close.

## Outcome
