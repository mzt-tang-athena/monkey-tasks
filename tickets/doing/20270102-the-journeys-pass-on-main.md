---
title: The Android journeys pass on main for the right reason
created: 2027-01-02
priority: high
assignee: work-laptop
pr:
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

- [ ] Each of the five journeys passes on an emulator, on main
- [ ] Each one fails on a build that breaks the thing it guards
- [ ] CI fails when a journey names a note the sample vault does not hold
- [ ] Each app fault the run found has a ticket

## Outcome

(filled in before moving to done/)
