---
title: Quests in the planner, Today and Settings
created: 2026-11-30
priority: normal
assignee: omp
pr: 282
depends: [20261130-app-reads-work-kinds, 20261130-vault-moves-to-dock]
---

## Spec

Build the quest half of ADR `20261124-optional-quests-and-evergreens`.
Mockups: `docs/assets/quests/`. Ignore their head-row switches,
which moved to Settings.

- A quest never goes overdue. Its `due` never rings, even with a
  time. Only `reminders` ring. Change `stores/tasks/reminder-sync.ts`.
- The outline mark from the glyph ADR's 2026-11-30 amendment.
- Week: owed tasks take the chip slots first, then quests. A quest
  with no slot leaves a hollow ring. `+N` counts owed tasks only.
- Month: one dot and one ring at most. The cell's accessible name
  counts tasks and quests apart. Before you pick a day, the list
  leaves quests out. A picked day shows an Optional group.
- Day and Today: an Optional group under the owed rows, never in
  Past or Overdue.
- A tick means "I went". On a repeat, a tick on day D writes
  `due: D`, then spawns the next one after D. The next note keeps
  `kind: "[[quests]]"`. Today `stores/tasks/spawn.ts` writes the
  task kind.
- Settings: a Planner section with a Quests switch, on by default,
  kept as `showQuests` in `lib/settings.ts`.
- Editor: a Kind chip that opens a picker like Status, with Task,
  Deed and Quest. A switch drops the fields the new kind cannot hold.
  Deed writes `status: "[[backlog]]"`. Quest needs a date: with none,
  the Due picker opens, and a cancel keeps the old kind.
- Quests stay off Main and the list tabs.

Check the week and month at 360pt wide.

## Acceptance

- [ ] A missed quest shows no red and never sits in Past.
- [ ] The week and month follow the slot and mark rules.
- [ ] A skipped weekly quest, ticked today, spawns next week's, and
      the new note is still a quest.
- [ ] A quest with a timed `due` and no `reminders` never rings.
- [ ] The month list leaves quests out until you pick a day.
- [ ] The Quests switch hides every quest mark, and it persists.
- [ ] TalkBack reads the switch and the month cell counts.
- [ ] The Kind chip turns a task into a quest and back, and a task
      into a deed. Each note passes `vault-check`.

## Outcome

Quests keep a row and show in the planner and Today. The rules table
says a quest is optional. It shows in the planner and Today, so no new
folder or status check decides it.

- Week chips take owed tasks first, then quests. A hidden quest leaves
  a hollow ring, and `+N` counts owed tasks only.
- Month draws one dot and one ring. The cell's name counts them apart,
  and a picked day groups its quests under Optional.
- Day and Today group quests under Optional, never Past or Overdue.
- A quest's due never rings. A tick writes `due: D` and spawns the next
  quest after D.
- Settings has a Planner Quests switch, on by default.
- The editor's Kind chip switches Task, Deed and Quest, and every
  written note passes `vault-check`.

Evidence: `~/code/monkey-tasks/worktrees/evidence-quests/`.
