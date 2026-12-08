---
title: The Journal's merge holds up while you type
created: 2026-12-04
priority: normal
assignee: omp
pr: 288
depends: []
---

## Spec

PR #274 made the Journal a page you write on. When Obsidian changes
the same block during a session, a save merges both. The review on
2026-12-04 found gaps that only show in that merge case.

1. **A fast keystroke can lose the Obsidian line.** A merge sets the
   base to `a, b, c`. A keystroke right after Return can make the
   native field refuse the merged text. The next change event then
   brings back text without `c`, and the next save deletes `c`.
   The reviewer could not reproduce it on a device.
2. **Return mid-block plus a merge.** The field collapses to
   `"a\nb\nc"`, with the caret at the start of `b`.
3. **A stale caret.** `caretAfter` can use a caret from before the
   Return when the text has no blank last line.
4. **`- - x` is half fixed.** Adding a line to that block rewrites
   `- - x` to `- x`, with the note's line ending. The fix covers only
   a save that changes nothing.

Reproduce item 1 on the emulator before fixing it. Fire an Obsidian
write and a keystroke together, as the merge e2e does on the web.
If it won't fire, say how hard you tried.

A deleted line is the worst outcome. A save must never remove a
bullet the session did not delete itself.

Item 5, from the #286 review: `keptTimeline` kept blocks by their place
in the note. A block Obsidian added above moved the open line to the
end. The kept layout now follows block identity.

## Acceptance

- [x] A save never drops a bullet that only Obsidian wrote.
- [x] Return mid-block, then a merge, keeps the new line and its caret.
- [x] `caretAfter` reads the caret after the Return.
- [x] A line added to a block leaves `- - x` untouched.
- [x] A block Obsidian adds above never moves the open line.

## Outcome

Each item, at HEAD before the fix, with the test that pins it:

- Item 1 was present in a new shape. A key that reported against
  older text could still drop a line another app wrote. Review found
  four shapes. They were two writes and a select. Then a late select,
  a tap in the frame, and an echo out of order. The field now holds
  only the session's lines, so no key reaches the other app's line.
  Four editor tests pin the shapes.
- Item 2 was present. A merge rebuilt the field from the block's
  bullets and collapsed a blank line. The save now merges at note
  level, so it never rebuilds the field's text.
- Item 3 was present. A key on the app's caret left the caret stale.
  A later merge then put the caret inside Obsidian's line. The device
  showed `- Wrote miYd-block` at base.
- Item 4 was present. `- - x` was rewritten when a line joined it.
  Bullets now match as the grammar reads them.
- Item 5 was present. The kept order counted blocks; it now follows
  the block itself, and the field follows its block.

Android, same journey at base and fixed, twice back to back. At base
the open line moved 443 to 591 px under 16:20 when a block joined
above. It held 443 px after the fix. Evidence under
`worktrees/evidence-journal-merge/`.

What runs next: a byte-preservation case sits in
`20261208-journal-duplicate-bullet-bytes`. The merge path has a unit
test per item and one device journey, `android-journal-merge.sh`.
