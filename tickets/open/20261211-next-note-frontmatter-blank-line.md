---
title: Next note frontmatter starts with a blank line
created: 2026-12-11
priority: normal
assignee:
pr:
depends: []
---

## Spec

Every note a tick makes for a repeat starts with the opening fence, a
blank line, then `kind`. The review of PR #299 saw it in all three
next notes (`note-open-next.md`, `note-back-next.md` and
`note-killed-next.md` in `worktrees/evidence-one-lane/`). It predates
that PR.

The serializer writes it, not `spawnInput`:

- `spawnInput` in `app/src/stores/tasks/task-actions.ts` returns fields
  only. It writes no text.
- `spawnContent` in `app/src/stores/tasks/spawn.ts` seeds the text as
  `"---\n\n---\n"`. `frontmatterSpan` needs a newline before the
  closing fence, so an empty block needs that blank line.
- `updateProperty` then keeps the empty first line and appends every
  key after it. The blank line stays above `kind`.
- A direct call returns `---`, a blank line, then `kind`.

The app reads the note fine. A tick's next note links back and shows
its row on the emulator. `js-yaml` parses the block, leading blank
line and all, into every key.

Obsidian was not run here. The block is plain YAML, and a leading
blank line is valid YAML. Obsidian most likely reads it, but no run
proves that. Check it on the phone before deciding how much the blank
line costs.

A fix could strip the blank line after `spawnContent` builds the
block. Another way is to teach `updateProperty` to insert above
leading blank lines. This ticket records the facts only. No fix rides
with PR #299.

## Acceptance

- [ ] A test shows `spawnContent` writes no blank line after the fence.
- [ ] A ticked repeat on the emulator starts `---` then `kind`.
- [ ] Obsidian on the phone shows the next note's properties and link.

## Outcome
(filled in before moving to done/)
