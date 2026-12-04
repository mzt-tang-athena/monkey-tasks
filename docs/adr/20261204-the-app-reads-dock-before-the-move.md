# The app reads Dock and the old folders, and writes Dock

- **Status:** accepted
- **Date:** 2026-12-04

## Context

Contracts ADR `20261130-work-notes-name-their-kind` puts every work
note in one `Dock/` folder. That is tasks, deeds, quests, series and
list notes. The old `Tasks/`, `Deeds/` and `Tasks/Lists/` retire.

The operator's phone runs 1.4.1. That app reads only the old folders.
A move before the phone has a 1.5 build would leave every list empty
on the phone. The app and the vault cannot move in the same day.

## Decision

The 1.5 app reads `Dock/` and the old folders together. It writes only
`Dock/`.

- A note name in both places shows once, from `Dock/`. Dock is where
  the note lives after the move, so the copy there is the one a tick
  edits. Showing the old copy would write a file the move then drops.
- A list name in both places also comes from `Dock/`. A broken Dock
  copy keeps its repair row, so the note to fix is never hidden.
- The app never writes an old folder. A capture makes `Dock/` on a
  vault that lacks it.
- A rename and a restore keep the note in its own folder. A repeat
  spawn makes the next note beside the one it came from.
- The order is: this release, the operator installs it, then a later
  lane moves the files.

## Consequences

The app reads three folders for a while, and merges them by name. That
costs two extra listings and a name map on each load. It buys a phone
that never shows an empty list during the move.

A note that lives in both places hides the old copy. That is a
deliberate loss: the old copy is a leftover, and the operator can see
it in Obsidian.

A later release stops the read of the old folders. It comes after the
move lands and no 1.4 install remains. That removal is the ticket's
step 5.
