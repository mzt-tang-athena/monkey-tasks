---
title: Add fits a 320 px screen
created: 2026-12-29
priority: normal
assignee:
pr:
depends: []
---

## Spec

At 320 px wide the tab bar cuts off the Add button at the right edge.
`main` does this too. A small phone, or large display settings, can be
that narrow.

## Acceptance

- [ ] The whole Add button shows at 320 px on every tab that has one.
- [ ] It still shows with text at 200%.
- [ ] A browser test measures it at 320 px.

## Outcome
