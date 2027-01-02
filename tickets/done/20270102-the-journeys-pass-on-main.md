---
title: The Android journeys pass on main for the right reason
created: 2027-01-02
priority: high
assignee: work-laptop
pr: 434
depends: []
---

## Spec

An emulator run on 2027-01-02 found five journeys in
`.claude/skills/verify-monkey-tasks/journeys/` that fail on main and on
1.5.3.

| Journey | What the run saw |
| --- | --- |
| `android-journal-merge` | The typed line stays under Retry |
| `android-tick-fast-taps` | 6 to 10 writes for ten taps, the limit is 2 |
| `android-one-lane` | One lane job more than it counts |
| `android-list-swipe` | `Tasks/Call Mum.md` is missing |
| `android-cold-start-vault-change` | `Tasks/Call Mum.md` is missing |

For each one, find out whether the app or the journey is wrong, and which
change caused it. Fix a wrong journey. Give an app fault its own ticket,
and leave the app code alone. No retry, longer wait or looser limit
counts as a fix.

No job runs the journeys, so a stale one shows only when someone runs
it. Add the smallest check that CI can run without an emulator.

## Acceptance

- [x] Each of the five journeys passes on an emulator, on main
- [x] Each one fails on a build that breaks the thing it guards
- [x] CI fails when a journey names a note the sample vault does not hold
- [x] Each app fault the run found has a ticket

## Outcome

All five journeys were wrong, and the app was right. No app code changed.

| Journey | Cause | Fix |
| --- | --- | --- |
| `android-journal-merge` | #386 asks before a save takes a line out | Answer with Retry |
| `android-tick-fast-taps` | A fast Mac ends a write between two taps | Hold storage still for the burst |
| `android-one-lane` | #368 queues `heal torn notes` at each start | Name each lane job |
| `android-list-swipe` | The sample moved Call Mum to `Dock/` | Ask the sample for the path |
| `android-cold-start-vault-change` | The same move | The same helper |

The limit of two writes stays. ADR `20261210-how-the-app-writes-the-vault`
promises it for taps that land during one write. The journey now makes
that condition true, and fails when a tap lands outside it.

Two faults made a journey depend on the one before it. The emulator took
a real touch for a pen, and the keyboard showed a pen toolbar. Text that
one journey typed came back in the next, since #394. Launch now prevents
both.

`make check-journey-notes` runs in CI without an emulator. It catches a
sample note that moved. It cannot catch a change in the app, such as #368
or #386. Only a run on an emulator can. The release smoke runs one
journey of 28 today. `20261224-android-lane-on-verify` and
`20261224-android-journeys-in-typescript` are the place to run them all
before each release.

Two Journal faults have tickets:
`20270102-tap-to-write-stays-clear-of-a-message` and
`20270102-an-open-line-keeps-the-gap-around-it`.
