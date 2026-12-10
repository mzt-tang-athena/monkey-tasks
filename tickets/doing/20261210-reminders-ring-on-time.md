---
title: A reminder rings at its time, not 15 minutes late
created: 2026-12-10
priority: high
assignee: omp
pr:
depends: []
---

## Spec

On the phone, a reminder often rings about 15 minutes after its
time. The operator saw it on 1.5.0.

The manifest asks for `SCHEDULE_EXACT_ALARM`. On Android 14 and
later, the system denies that by default. Without it, Android may
batch a ring into a later window. That is a guess. Prove the cause
first.

- Reproduce a late ring on the emulator, with the phone idle.
  Use the release APK, the screen off, and Doze forced on.
- Find out how the app schedules a ring, and if Android keeps
  it exact.
- Fix the cause. Options include asking for the exact alarm
  permission in Settings, or `USE_EXACT_ALARM` if the app
  qualifies. Write an ADR for the pick.
- If the app can't ring on time, Settings says so and links to
  the system switch.

## Acceptance

- [ ] An emulator run with Doze forced shows a ring within one
      minute of its time.
- [ ] The same run on the old build shows the late ring.
- [ ] Settings shows if Android allows exact rings.

## Outcome
