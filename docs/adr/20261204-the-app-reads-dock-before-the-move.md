# The app reads Dock and the old folders, and writes Dock once it exists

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

The 1.5 app reads `Dock/` and the old folders together. It writes
`Dock/` only once that folder exists.

- A capture writes to `Dock/` when the vault has it.
- Without `Dock/`, a capture writes to `Tasks/`, as 1.4 does.
- A Board add follows the same rule. 1.4 puts its deed in `Tasks/`.
- The app never makes `Dock/`. The move lane makes it first.
- A 1.4 install keeps seeing new notes until the move.
- A name in two folders shows both rows, each with its own uri.
- A tick, an edit or a delete then touches one file.
- A rename and a restore keep the note in its own folder.
- A list name in two folders shows both notes too.
- A broken copy keeps its repair row beside the good one.
- The order is: this release, the install, then the move.

## Consequences

We read three folders for a while, and merge them into one list. That
costs two extra listings on each load. It buys a phone that never
shows an empty list during the move.

Once `Dock/` exists, a 1.4 install no longer shows new notes, because
capture writes there. We accept that. The operator installs 1.5 before
the move lane makes `Dock/`. The phone then never runs a version that
cannot see the new notes. A lingering 1.4 install keeps its old notes
and misses only what 1.5 writes after the move.

A name in two folders shows twice until the move takes the old copy.
That is a visible leftover. The operator can see both in Obsidian and
delete the old one.

A later release stops the read of the old folders. It comes after the
move lands and no 1.4 install remains. That removal is the ticket's
step 5.
