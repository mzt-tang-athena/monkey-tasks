# Quests and evergreens are optional kinds in the planner

- **Status:** accepted
- **Date:** 2026-11-24, accepted 2026-11-30

## Context

The operator wants two new things in the planner. An optional
quest is an event they could join, such as figure drawing. An
evergreen is a practice they always want to do, such as reading.
The operator may do either, and nothing breaks if they skip it.

Today the app has one kind of task, and every task is a commitment. We
seeded quests and evergreens as plain tasks in the web preview.
Quests went overdue, filled the week's chip slots, and dotted
every month cell. A drag of an evergreen onto a day wrote a due
date onto it. It then left the pool after one use.

Release 1.4 added a Today list, a Board for deeds, and a Built-in
lists section in Settings. Ticket 0092 holds the findings, the
mockups and the design session. This record held the discovery's
proposal, an `optional` flag on the task. The operator settled a
different shape on 2026-11-29 and 2026-11-30.

## Decision

Quests and evergreens are their own kinds of note. Contracts ADR
`20261130-work-notes-name-their-kind` defines them. A quest is
`kind: "[[quests]]"` with a `due`. An evergreen is
`kind: "[[series]]"` with no rule, and it makes tasks.

The app reads the kind, never a mix of fields. One table holds the
rules for each kind: whether the operator owes it, how it ends, and
where it shows. Tasks and deeds are commitments. Quests and evergreens
are optional.

- **Never late.** An optional item never goes overdue. It never
  sits in Overdue or Past. Its `due` never rings, even with a time.
  Only its `reminders` ring.
- **A quest tick means "I went".** The tick completes that day's
  quest. On a repeat, a tick on day D first writes `due: D`, then
  spawns the next one after D. The next note keeps
  `kind: "[[quests]]"`. Phase 2 of the contracts ADR replaces that
  step.
- **An evergreen drop writes a dated task.** A drag onto a day
  leaves the evergreen alone. It writes `<name> <date>.md`, an owed
  task with `series: "[[<evergreen>]]"`. Completing or deleting
  the evergreen in the editor retires it.
- **The outline mark.** An optional item draws as an outline. An
  owed item draws filled. The glyph ADR carries the amendment.
- **Today.** Today's quests sit in an Optional group under today's
  tasks. Evergreens have no date, so Today never shows them. A
  dated task from a drop shows like any other task.
- **Week.** Owed tasks take the two chip slots first. A quest fills
  a free slot, in time order. Without one, it leaves a hollow ring
  by the date. `+N` counts owed tasks only.
- **Month.** A cell shows one filled dot for owed tasks and one
  hollow ring for quests, at most. It never shows a count. Its
  accessible name counts them apart. Before you pick a day, the
  list under the grid leaves quests out. A picked day lists owed
  tasks, then an Optional group.
- **Evergreen strip.** The planner shows the evergreens in a strip
  under its head row. A tap on one opens it in the task editor. Add
  from the strip makes an evergreen: `kind: "[[series]]"` with
  `makes: "[[tasks]]"` and no rule.
- **Kind in the editor.** The task editor gains a **Kind** chip. It
  opens a picker like Status: Task, Deed, Quest and Evergreen. A
  switch drops the fields that the new kind cannot hold, and writes
  what it needs. Deed writes `status: "[[backlog]]"`, as capture on
  Board does. Quest needs a date: with none, the Due picker opens,
  and a cancel keeps the old kind. Evergreen writes
  `makes: "[[tasks]]"`, and drops the date and any repeat rule.
- **Switches in Settings.** A Planner section, next to Built-in
  lists, switches quests and evergreens. Both start on.
  `lib/settings.ts` keeps them as `showQuests` and `showEvergreens`.
- **Off the Lists screen.** Quests and evergreens stay off Main and
  the list tabs, as deeds do. A built-in tab can come later.

### Options we rejected

- **An `optional` flag on the task.** This was the discovery's
  proposal. Each role marked by a field is one more check that must
  agree with `status`. The contracts ADR lists its other options.
- **Writing `due` onto the evergreen.** The evergreen leaves the
  pool after one use. That is the bug in the before shots.
- **No tick on a quest.** A quest would only fade after its day.
  The operator wants a record of going.
- **Low opacity and blur.** Faded text breaks the contrast rule from
  ticket 0082. Android has no cheap backdrop blur.
- **Switches in the planner's head row.** A compass and a plant icon
  crowd the row at 360pt. The operator prefers Settings.
- **Quests hidden by default.** The planner is where the operator
  sees what they could join.

## Consequences

The Kind chip becomes the way to make a deed. A Status field shows
only on a deed.

Each evergreen drop adds a note to the vault. That is the price of a
history: Obsidian backlinks on the evergreen list each dated task.

The repeat tick for quests changes twice. Phase 1 moves `due` to the
day ticked. Phase 2 moves repeats onto series notes. It decides when
a dated note gets written, so a skipped quest can leave none.

The build waits for the contracts schema. The child tickets of 0092
list the order.

## Amendment 2026-12-07: what the strip shows, and what the switch drops

`20261130-planner-evergreens` built the evergreen half. Two details
needed a call the decision above leaves open.

- **Who the strip shows.** A series the operator may drag has no rule
  and makes tasks. A series with a rule, or one that makes quests,
  belongs to the repeats-on-series work. The strip leaves it out.
  A completed evergreen leaves the strip, and an untick brings it
  back. The row it draws comes from the same rules table as every
  other kind. It shows on a new `strip` surface that only a series
  reaches. Main, Today and the list tabs never see one.
- **What the switch drops.** An evergreen drops its date and its
  rule. It also drops `reminders`, alerts and `list`.
  The alternative kept a list or a reminder on a note with no date.
  A list would put an evergreen on a list tab it must stay off. A
  reminder on a dateless note reads as a promise the kind cannot keep.
  The drop is one way. A switch back to Task leaves those fields
  empty. The operator sets a date, a rule, a list or a reminder again
  if the note needs one.
