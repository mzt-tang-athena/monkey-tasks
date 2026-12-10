---
title: Reference link press area flake at 360
created: 2026-12-10
priority: high
assignee: omp
pr: 296
depends: []
---

## Spec

The web test for a reference link's press area at 360 fails now and
then in reduced motion. The tap on the link's padded top edge opens no
reference sheet. The line behind it opens for writing instead. CI sees
this on branches that never touch the journal. It happened in run
48653883036 on PR 294, and at head 85c5006 in PR 286. The suite has no
retries, so each hit is a red PR on unrelated work.

The earlier lane blamed the done log pushing the lines down and made
`openJournal` wait for the done row. That wait is in place and the test
still fails, so the wait was not the cause.

The tap matters to a real user. A thumb on a link's top edge has to
open the note, not the line's editor.

## Acceptance

- [x] The failure reproduces locally in reduced motion at a recorded
      rate, before any change.
- [x] The root cause comes from runtime evidence: what sits under the
      tap point when it fails, and why.
- [x] The fix makes the same run 0 in at least 200 tries.
- [x] The app's press area holds on a real phone-sized viewport.
- [x] CI is green on the PR head.

## Outcome

- Cause: the page scrolls to its end as the done log lands. The test
  read the link's box mid-scroll and pressed there. The press opened
  the line about 140 px below.
- Fix: the test presses through the locator with a position. Playwright
  waits for the link to hold still, and checks the link is under it.
- 16 of 200 failed before, 0 of 200 after, under the same load.
- No app change: the 28 pt press box already covered the rule. The
  padded top edge still opens the sheet.
- Another flake, `reorder.spec.ts:282`, timed out in PR 295. Its click
  never dispatched, so it does not share this cause. Nobody fixed that
  one yet.
