---
title: Two changes to different parts of a note merge on their own
created: 2026-12-29
priority: normal
assignee:
pr:
depends: [20261228-retry-shows-the-other-value]
---

## Spec

Two devices change one note. The sheet asks for `Keep mine` or
`Use theirs`, and each answer drops one of the two changes. Two changes
often touch different lines. One device adds a first line, and the other
adds a last line. A merge could keep both and ask nothing.

The parts are there. The session holds the note as the sheet opened it,
the typed note and the note on disk. `differences.ts` finds the lines
that differ, and `keepReferenceText` already merges one section.

**The operator decides first.** Three choices:

- Merge when the two changes touch different lines. Ask when they touch
  the same line. This removes most of the questions.
- Add a third button, `Keep both`, that merges when the user taps it.
- Change nothing.

A merge can join two changes that make no sense together. The first
choice shows the user nothing when that happens, and the second does.

## Acceptance

- [ ] The operator picked one of the choices, and the ADR records it.
- [ ] A property test shows that a merge keeps each line that either
      device added.
- [ ] A change to the same line still asks.

## Outcome

(filled in before moving to done/)
