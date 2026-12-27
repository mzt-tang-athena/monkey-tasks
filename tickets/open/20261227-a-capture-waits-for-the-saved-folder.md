---
title: A capture waits for the saved folder
created: 2026-12-27
priority: low
assignee:
pr:
depends: []
---

## Spec

At a cold start the app draws its screens before it has read which
vault folder the user granted. `VaultProvider` reads it in an effect,
and `root` is null until then. The Add button already works.

A capture sent in that window fails with `connect a vault folder
first`, though the app has a folder. The sheet keeps the text, and
Retry saves it. An Inbox note takes the same path in
`use-create-note.ts`.

A component test that holds `savedRoot` open shows it every time. On a
phone the read is two small file calls, so the window is short. Nobody
has measured it there.

- Let a write that starts before the read wait for the folder.
- Keep today's message for an app with no folder.

## Acceptance

- [ ] A capture sent before the folder read saves after it, with no toast.
- [ ] An Inbox note does the same.
- [ ] With no folder granted, a send still says `connect a vault folder first`.

## Outcome
