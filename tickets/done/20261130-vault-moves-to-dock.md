---
title: Work and list notes move to one Dock folder
created: 2026-11-30
priority: normal
assignee: omp
pr: 332
depends: [20261130-app-reads-work-kinds, 20261124-deed-vault-tidy]
---

## Spec

Contracts ADR `20261130-work-notes-name-their-kind` puts tasks,
deeds, quests, series and list notes in one `Dock/` folder.
`Tasks/`, `Deeds/` and `Tasks/Lists/` retire.

The order matters, because the operator's phone runs 1.4.1. That app
reads only the old folders. A move before the phone has a 1.5 build
would show empty lists on the phone.

1. The app reads `Dock/` and the old folders. It writes `Dock/` only
   once that folder exists. Without it, the app writes `Tasks/`, so a
   1.4 install keeps seeing new notes. It still reads the old folders
   until the move lands, so no note vanishes during the move. It ships
   in 1.5.0. This PR is that step.
2. The operator installs the release.
3. A later lane lists the moves and gets the operator's yes, as the
   deed tidy does. No property changes, so ticket 0094's rule against
   bulk rewrites holds. On 2026-11-30 that was 15 tasks, 61 deeds and 1
   list note. On 2026-12-04 the list holds 28 tasks, 61 deeds and 1
   list note, as `worktrees/evidence-dock/move-list.md` shows.
4. A later lane moves the files. Change no property: every note already
   carries its kind. Check that every link still resolves.
5. A later release drops the old folder paths from the app.

This ticket stays open until steps 4 and 5 land.

## Phase B notes

- The move lane makes `Dock/` as its first step. The app never makes
  it, so until then capture writes `Tasks/`.
- Once `Dock/` exists, 1.4 no longer shows new notes. Install 1.5
  first, then move.

## Decision

- The operator, via the main session, dropped the Dock move for tasks
  and deeds. The folder is export detail now that tasks are rows. Keep
  the Dock read. Close the ticket as decided. (2026-12-17)

## Acceptance

- [ ] The app shows the same rows before and after the move.
- [ ] `vault-check` passes on the live vault after the move.
- [ ] No link in the vault breaks.

## Outcome

Closed as decided. The operator dropped the Dock move for tasks and
deeds. The folder is export detail now that tasks are rows. The app
keeps the Dock read and stays on the old paths.
