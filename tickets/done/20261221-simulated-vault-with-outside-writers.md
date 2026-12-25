---
title: A simulated vault with outside writers
created: 2026-12-21
priority: high
assignee: work-laptop
pr: 366
depends: []
---

## Spec

The note bugs that reached the phone lost lines, kept deletes and
changed bytes. The operator hit each in use, and a fuzz came after.
The tests that exist model the editor's state, not the vault.

The fake SAF's `writeDocument` is atomic and synchronous. The real
write is not: `adapters/saf.ts:90-97` truncates, then writes. Nothing
models Obsidian or LiveSync writing the same note, a read during a
write, or a kill mid-create.

Build a deterministic simulation that runs the real write paths:

- A fake vault where a write can tear, stall or interleave, and a
  create can leave an empty file.
- Outside writers that model Obsidian edits and LiveSync's late,
  whole-file replays.
- A seeded scheduler that interleaves app writes, outside writes,
  reads and kills, and prints the seed on failure.
- Invariants checked after every step: no typed line lost, no
  deleted line back, no untouched byte changed, no duplicate note.

Start with the Journal and the Inbox, which stay on markdown.

## Acceptance

- [x] The simulation runs the real Journal and Inbox write paths.
- [x] It finds the compare-and-write gap in `notes.ts:86` on a seed.
- [x] A failing seed replays the same steps.
- [x] It runs in `make ci` within a fixed time budget.
- [x] A guide in `docs/guides/` says how to add a writer.

## Outcome

The simulation lives in `app/src/testing/vault-sim`. It gates every
document provider call. The real Journal and Inbox save paths then
interleave with Obsidian, desktop and LiveSync writers. A seeded
scheduler picks each step. Step names follow `NoteSync.tla`. A failing seed prints its
steps, and a seed or a trace replays them.

It finds the compare-and-write gap in `writeNoteIfUnchanged` on seed 2.
It finds a torn note after a kill between the truncate and the bytes. It
also finds LiveSync's stale replay and a deleted line coming back.
Controls with atomic writers find nothing across 300 seeds.

Left out: the scheduler skips a Journal block edit and an Inbox
create. The invariants read lines and never bytes. The guide lists
the limits.
