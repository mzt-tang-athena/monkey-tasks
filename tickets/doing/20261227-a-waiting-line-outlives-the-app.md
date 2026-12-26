---
title: A waiting Journal line outlives the app
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 386
depends: []
---

## Spec

A Journal line whose save failed waits in memory only. Dismiss the
toast and close the app, and the line goes. The review of PR #385
lost text that way in 8 of its random runs. Keys typed since the last
save go too when Android kills the app.

A waiting line must still be there on the next start. The app then
saves it once, to the day you typed it on.

**The file.** One small file per unsaved line, in the app's own folder.
It holds the vault root and the line's session. That is its text, its
day, its block and what its last save tried to write.

**The write.** On each key, and once more just before a save writes the
note. That second write holds the line as if the save had failed. The
next start can then tell whether the save landed.

**The end.** The file goes once the note holds the text, or the line has
nothing left to save.

The planned writes in `planned-writes.ts` do not fit. A plan holds a
whole note and goes once another app changes that note. The app must
plan a line again on the note as it now reads. The press files keep one
action until it lands, so a line uses the same JSON store.

## Acceptance

- [x] A line under a dismissed toast lands once, on its own day, after
      a kill and a new start.
- [x] Keys typed and never saved land the same way.
- [x] A kill at any step of a save neither loses nor doubles a line.
      The test runs the real hook and save on the memory vault.
- [x] The next start never overwrites what another app wrote meanwhile.
- [x] The page shows a line of its day while the line waits. The toast
      names a line of another day.
- [x] A line kept for another vault folder stays out of this one. That
      holds when the folder changes while the app runs.
- [x] A failed read at the start, or a full disk, loses and doubles
      nothing.
- [ ] The random runs with kills and restarts lose and double nothing.
- [ ] A force-stop on the emulator, with a failed line waiting, keeps
      the line.

## Outcome
