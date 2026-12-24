---
title: The Android journeys move to TypeScript
created: 2026-12-24
priority: low
assignee:
pr:
depends: [20261224-android-lane-on-verify, https://github.com/mzt-tang-athena/verify/blob/main/tickets/open/20261224-android-journey-fixture.md]
---

## Spec

Design unit 3.5 of the verify program
(`docs/reference/design.md` in mzt-tang-athena/verify). verify's Android
fixture runs Playwright Test files against the emulator, with
`workers: 1`. A journey becomes a `*.journey.ts` file whose each `test()`
is one claim, and its title is the claim's text. This ticket ports the
21 bash journeys in `.claude/skills/verify-monkey-tasks/journeys/`,
`android-*.sh`, a few per PR.

- Each `sleep` becomes the UI state it waited for. verify has no sleep
  action, and its `waitForTimeout` throws.
- A port keeps the evidence file names of the bash journey it replaces.
- Mark what a surface cannot prove with `unproven(claim, reason)`, so the
  proof lists it as not verified.
- Variants are Playwright projects, such as `animations-off`.
- The last PR deletes the bash runner path, the `journeys/android-*.sh`
  files and the code that ran them. The ticket stays open until then.

Overlap: `20261221-e2e-waits-on-events` covers the web specs and the web
journeys only. Do not widen it to these.

## Acceptance

- [ ] Each ported journey passes 20 repeats in a row, with its bash
      evidence file names.
- [ ] No ported journey holds a sleep or a `waitForTimeout`.
- [ ] The last PR deletes the bash runner path, and no
      `journeys/android-*.sh` remains.

## Outcome

(filled in before moving to done/)
