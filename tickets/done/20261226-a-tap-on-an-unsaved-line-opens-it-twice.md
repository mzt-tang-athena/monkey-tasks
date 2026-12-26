---
title: A tap on an unsaved Journal line opens it twice
created: 2026-12-26
priority: normal
assignee: work-laptop
pr: 385
depends: []
---

## Spec

A new Journal line shows on the page before its first save lands. A tap
on it then opened a second session for the same line. Each session
saved its own copy. A failed save could then duplicate or drop text.

Repro on main at 8051b6e5, with the note for the day at
`9:00 / breakfast`:

1. Start a new line, type `eggs` and press Return.
2. Tap Add. The write lands, then reports an error.
3. Type `tea` and press Return. The save stops, and the page reads the
   note again. It now shows `eggs`.
4. Tap `eggs`, type `toast` under it and close the field.
5. Tap Retry.

The note then holds `eggs` twice. It must hold it once.

In random runs on one day, main lost or doubled text on 114 of 2000
seeds. Runs with no taps failed on 3 of 600. Those three have another
cause. A failed save kept the older text for its retry.

## Acceptance

- [x] A tap on a line before its first save lands opens the same
      session. The caret sits on the tapped bullet.
- [x] The note holds one copy when that save and the next both fail.
- [x] A tap on a waiting line that had landed after all holds one copy
      too.

## Outcome

#385 fixed this with its single save queue. `edit` in
`use-journal-writing.ts` finds the unsaved session you tapped. It then
opens that session again. `use-journal-writing.queue.test.tsx` holds the
cases. The same 2000 seeds now lose and double nothing.
