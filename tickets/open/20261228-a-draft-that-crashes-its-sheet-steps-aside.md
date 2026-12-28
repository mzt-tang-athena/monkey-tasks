---
title: A draft that crashes its sheet steps aside
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261227-typed-text-survives-a-new-activity]
---

## Spec

A draft whose text crashes the sheet lets the app start. Add then opens
the same draft, so it crashes that tab again. The text stays in its
file, but the user cannot capture there. Nobody has seen real text do
this. The review of PR 394 found it with a forced crash.

A guard needs three parts, which is why PR 394 left it out:

- Catch the crash in the dock's hook, and in the form that the overlay
  host draws.
- Open the sheet empty, and remember which draft crashed.
- Show the crashed text with Copy text and Discard. The toast in
  `20261228-a-task-edit-survives-a-new-activity` offers the same two.

Build it after that toast lands, and reuse the toast.

## Acceptance

- [ ] With a draft that throws while it draws, Add opens an empty sheet.
- [ ] The user can copy the text or discard it.
- [ ] A new capture saves on that tab.

## Outcome
