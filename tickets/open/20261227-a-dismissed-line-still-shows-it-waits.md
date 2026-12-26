---
title: A dismissed line still shows that it waits
created: 2026-12-27
priority: medium
assignee:
pr:
depends: []
---

## Spec

The review of PR #386 found this on an emulator. After Dismiss, a line
the note does not hold looks the same as a saved one.

1. Edit the line `9:00 / milk` to `oat milk`, and let the save fail.
2. Tap Dismiss on the toast.
3. The page shows `oat milk` with no mark. The note still holds `milk`.

The line does wait. The app sends it again after the next save that
lands and at the next start. Nothing on the page says so, and
the operator can take it for saved. The text can sit in the app's folder
for days, while Obsidian shows the old line.

`drawWaiting` in `app/src/lib/journal/writing.ts` draws the waiting
lines on top of the note. It already knows which blocks they are. The
page can mark those blocks, for example with a quiet label beside the
time. A tap on the mark can bring the toast back.

## Acceptance

- [ ] After Dismiss, a waiting line shows a mark on the page. A screen
      reader hears it too.
- [ ] The mark goes once the note holds the line.
- [ ] A line whose first save still runs shows no mark.

## Outcome
