---
title: Quests in the planner, Today and Settings
created: 2026-11-30
priority: normal
assignee:
pr:
depends: [20261130-app-reads-work-kinds]
---

## Spec

Build the quest half of ADR `20261124-optional-quests-and-evergreens`.
Mockups: `docs/assets/quests/`. Ignore their head-row switches,
which moved to Settings.

- A quest never goes overdue and rings only for its `reminders`.
- The outline mark from the glyph ADR's 2026-11-30 amendment.
- Week: owed tasks take the chip slots first, then quests. A quest
  with no slot leaves a hollow ring. `+N` counts owed tasks only.
- Month: one dot and one ring at most. The cell's accessible name
  counts tasks and quests apart. A picked day shows an Optional group.
- Day and Today: an Optional group under the owed rows, never in
  Past or Overdue.
- A tick means "I went". On a repeat, a tick on day D writes
  `due: D`, then spawns the next one after D.
- Settings: a Planner section with a Quests switch, on by default,
  kept as `showQuests` in `lib/settings.ts`.
- Editor: a Kind chip that opens a picker like Status, with Task,
  Deed and Quest. A switch drops the fields the new kind cannot hold.
- Quests stay off Main and the list tabs.

Check the week and month at 360pt wide.

## Acceptance

- [ ] A missed quest shows no red and never sits in Past.
- [ ] The week and month follow the slot and mark rules.
- [ ] A skipped weekly quest, ticked today, spawns next week's.
- [ ] The Quests switch hides every quest mark, and it persists.
- [ ] TalkBack reads the switch and the month cell counts.
- [ ] The Kind chip turns a task into a quest and back.

## Outcome
