---
title: Quiet actions and focus files keep their checks
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-a-tick-sounds-and-buzzes, 20261229-a-field-that-opens-takes-every-letter]
---

## Spec

PR 420 and PR 416 were open on 2027-01-02. They leave these gaps. Skip
a part that its PR closed before it merged.

**The tick sound.** Only your own tick plays. No test holds that these
stay quiet:

- `Use theirs` in the sheet
- a drag to Done on the Board
- a reminder's Done button
- the sheet that comes back after a failed save

A sound added to any of them passes the tests.

**The lint block.** PR 416 adds a block in `app/eslint.config.js` for
`text-input.tsx` and `block-editor.tsx`. It replaces
`no-restricted-syntax` for those two files and leaves out `caseStepRules`.
An `act` import from `react` is then allowed in them.

**The focus of the Journal line.** `block-editor.tsx` hands `onFocus` to
`useSelfFocus` and spreads the result on its field. Dropping `onFocus`
from that call, or passing `onFocus` after the spread, passes the tests.
The second one takes the hook's own `onFocus` away.

**The device check.** `journeys/android-first-letters.sh` opens the
Journal line only empty, from `Tap to write`. No run opens a line that
the note holds.

## Acceptance

- [ ] A test fails when any of the four quiet paths plays a sound
- [ ] Lint refuses `act` from `react` in both focus files
- [ ] A test of the loaded config holds that
- [ ] A test fails when the Journal field loses either focus handler
- [ ] The journey also opens an existing Journal line, and its letters
      land

## Outcome

(filled in before moving to done/)
