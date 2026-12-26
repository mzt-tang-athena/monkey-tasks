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

**The end.** The file goes once the note holds the text, or the field
holds none. The app keeps no deletion across a restart.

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
- [x] The random runs with kills and restarts lose and double nothing.
- [x] A force-stop on the emulator, with a failed line waiting, keeps
      the line.

## Outcome

`app/src/lib/journal/kept-lines.ts` keeps one file per unsaved line. The
hook writes it on each key and just before each save. The file goes once
the note holds the text. The next start hands every kept line to the
save queue. The queue reads the note before it plans.

A failed save now remembers what its last real try knew. A Retry can
write nothing, because the note changed or did not read. It keeps that
memory.
The random runs with failed reads found the gap.

- `use-journal-writing.kept.test.tsx` kills the app at each step of a
  save. It also covers another folder, a failed read and a full disk.
- 6,400 random runs with 12,514 kills lost and doubled nothing. The
  probes stay outside the repo.
- 6,400 more runs let another device change the note between a kill and
  the next start. None removed that device's text without asking. The
  sync model still finds one path, and the ADR accepts it.
- `android-journal-kill.sh` force-stops the app on an emulator, with a
  failed line waiting and again with keys unsaved.
- The sync model checks a kept line against a kill in `NoteSync.tla`.
- ADR `20261227-a-journal-line-is-kept-until-it-lands` holds the choice
  and the rejected options.

One case can still bring a line back. The app dies before the file goes,
and another app deletes that line before the next start.
