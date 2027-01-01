---
title: Quiet actions and focus files keep their checks
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-a-tick-sounds-and-buzzes, 20261229-a-field-that-opens-takes-every-letter]
---

## Spec

PR 420 and PR 416 were open on 2027-01-02. Each leaves one gap. Skip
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

## Acceptance

- [ ] A test fails when any of the four quiet paths plays a sound
- [ ] Lint refuses `act` from `react` in both focus files
- [ ] A test of the loaded config holds that

## Outcome

(filled in before moving to done/)
