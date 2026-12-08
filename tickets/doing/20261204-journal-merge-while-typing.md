---
title: The Journal's merge holds up while you type
created: 2026-12-04
priority: normal
assignee: omp
pr:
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

## Acceptance

- [ ] A save never drops a bullet that only Obsidian wrote.
- [ ] Return mid-block, then a merge, keeps the new line and its caret.
- [ ] `caretAfter` reads the caret after the Return.
- [ ] A line added to a block leaves `- - x` untouched.

## Outcome

(filled in before moving to done/)
