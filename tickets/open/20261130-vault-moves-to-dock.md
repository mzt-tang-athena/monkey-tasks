---
title: Work and list notes move to one Dock folder
created: 2026-11-30
priority: normal
assignee:
pr:
depends: [20261130-app-reads-work-kinds, 20261124-deed-vault-tidy]
---

## Spec

Contracts ADR `20261130-work-notes-name-their-kind` puts tasks,
deeds, quests, series and list notes in one `Dock/` folder.
`Tasks/`, `Deeds/` and `Tasks/Lists/` retire.

1. The app reads and writes `Dock/`. It still reads the old folders
   until the move lands, so no note vanishes during the move.
2. Capture and every new note write into `Dock/`.
3. List each note to move and get the operator's yes, as the deed
   tidy does. No property changes, so ticket 0094's rule against
   bulk rewrites holds. On 2026-11-30 that was 15 tasks, 61 deeds and 1
   list note. The 11 status-less deeds leave first, through the
   deed tidy.
4. Move the files. Change no property: every note already carries
   its kind. Check that every link still resolves.
5. Drop the old folder paths from the app.

## Acceptance

- [ ] The app shows the same rows before and after the move.
- [ ] `vault-check` passes on the live vault after the move.
- [ ] No link in the vault breaks.

## Outcome
