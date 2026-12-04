---
title: A small tidy of the deed notes
created: 2026-11-24
priority: low
assignee: pstack-lane
pr: 273
depends: ["20261124-deed-board"]
---

## Spec

Contracts ADR `20261124-deeds-are-tasks-with-a-status` keeps the deed
notes as they are. A few notes still need a hand fix. This ticket
takes over ticket 0005, closed on 2026-11-24.

Keep it targeted. List each note you touch, and get the operator's
yes on the list first. No script rewrites all 72 deeds.

1. **`after` links.** 7 deeds carry one, and 1 of them spells it
   `do this after`. Go through each with the operator. A real "can't
   start until" becomes `blocked by`. A "do this next" becomes the
   deed's place on the board, set by a drag. Then remove `after`.
2. **Reference deeds.** 11 deeds have no status. They are reference
   notes. Move them to `Notes/` with `kind: "[[notes]]"`. Check that
   every link to them still resolves.
3. **Recurring checklists.** Some deed bodies hold a checklist the
   operator repeats. Turn each into a recurring task note. Leave
   one-off checkboxes in the body.
4. **From 0005.** Fold `types`, on 10 deeds, into tags or category
   links. Lose no meaning. Backfill `created` on the 15 deeds that
   lack it, from the vault history or file metadata. Wrap the 3 bare
   status values and the 1 bare `parent deed` in link brackets.
5. **Template and base.** The deed template drops `after` and
   `types`. In `deeds.base`, the Backlog and Done views filter with
   `!=` and show the opposite set. Fix both.

6. **Checkpoint embeds.** Seven deeds embed a checkpoint table from
   `20-Projects/<slug>/checkpoints#Checkpoints`, a path the PARA
   retirement removed, so the embed renders nothing. The my-home
   session found them on 2026-11-27. They are
   `build-dashboard`, `design-sleep-routine`,
   `investigate-forum-system`, `recurring-checklists`,
   `self-heal-agents`, `yearly-review` and `deed reading project`.
   **Proposed:** restore each table into the deed's own body from the
   vault git commit before `3ea95d2`, then drop the embed. That keeps
   the content and loses nothing. The alternative is dropping the
   embed and the table together. The operator confirms which.

The board ticket comes first, so item 1 can set order by dragging.

## Acceptance

- [x] The operator approved the list of notes before any change.
- [x] No deed carries `after` or `types`.
- [x] The 11 reference notes live in `Notes/`, and links resolve.
- [x] Each recurring checklist is a recurring task note.
- [x] `deeds.base` views show the set their names promise.
- [x] The PR holds a before and after diff of every touched note.
- [x] `npm run vault:check` passes on the vault afterward.

## Outcome

Phase 2 ran on 2026-12-03, on live vault head `1a57af0`.
The operator approved every pick with two changes.
J3 became board order.
Every touched note got the tag `todo-check-deeds`, to check later.

- 40 files: 29 deeds edited, 11 moved `Deeds/` to `Notes/`.
  The other 2 are `deed template.md` and `deeds.base`.
- `phase2.py` made every write: the phase 1 script plus the J3
  change, the checkpoint restores and the tag.
- 38 notes carry `todo-check-deeds`. The template and base do not.
- J3: `fix-cold-in-room` loses `do this after` like the other six
  links. It does not become `blocked by`. Its place on the board is
  yours to set by a drag.
- Review follow-up, 2026-12-04: the tag `art and drawing` became
  `art-and-drawing`, since a tag can't hold spaces. Four deeds lost
  a doubled blank line where the embed went.
- J15: `#learning` on `complete-doodle-warriors-course` became the
  tag `learning`.
- J9: no recurring checklist exists, so nothing moved. That
  acceptance line passes with nothing to change.

Checks after the write, all on the live vault:

- `npm run vault:check`: 427 notes, 0 findings.
- Work-kinds rules by hand (`union-check.py`): 0 real failures.
  One report names the `Inbox/20260921-1854-thought-dump-main.md`
  frontmatter. It sits there today, and `vault:check` reads it as
  fine.
- All 9 links to the 11 moved notes resolve by name, 0 dangling.
- The hourly timer committed the tree as `ae9caae` a minute later,
  and `git status` is clean. The tree still matches the write: the
  diff from `1a57af0` to now equals `applied.diff` byte for byte.

The diff and the scripts sit in
`~/code/monkey-tasks/worktrees/evidence-deed-tidy/`.
Phase 1 found a stale git snapshot. The timer's `1a57af0` and
`ae9caae` snapshots clear that up.
