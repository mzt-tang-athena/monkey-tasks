---
title: An open sheet follows a rename by another app
created: 2026-12-29
priority: low
assignee:
pr:
depends: []
---

## Spec
Open a task on the phone and start to type. Rename its file in Obsidian on
another device, and let sync bring the change. The sheet closes. The app
then offers the typed text with "Copy text", so the words stay.

The app reads the rename as one file that went and one that came. Nothing
links the two, so it cannot tell which task the sheet should show. The
stable row ids in ADR `20261214-tasks-live-in-sqlite` give it that link.

## Acceptance
- [ ] The sheet stays open on its task after a rename by another app
- [ ] Text typed before the rename stays in the field
- [ ] A second task that takes the old name does not open in the sheet

## Outcome
