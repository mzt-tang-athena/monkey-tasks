---
title: The axe palette specs fit the default timeout
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

`app/e2e/specs/theme.spec.ts:123` and `gallery.spec.ts:461` set
`test.describe.configure({ timeout: 90_000 })`, three times the
default. #143 raised the theme budget when the Journal joined the
loop, because 30 s "was close". A raised timeout hides a slow test
until a loaded runner crosses it:

- Run 45971777163 (2026-11-27) failed `theme.spec.ts:125` with "Test
  timeout of 90000ms exceeded", inside an axe `frame.evaluate`.
- Each `theme.spec.ts` palette test runs seven axe scans in one test:
  five on the whole page and two on a dialog. The comment at `:120`
  still says six.

Suspected cause, a guess: axe's cost grows with the DOM. Seven scans
in series on a loaded runner pass any fixed budget.

Reproduce on demand: drop both timeouts back to the 30 s default.
Run both specs with Chrome's CPU throttled 4x
(`Emulation.setCPUThrottlingRate`). Or run them with 6 workers while
8 busy loops load the CPU. Record each scan's time and each failure.

Split the specs: one test per screen and palette, each within the
default 30 s. Scope each scan to the screen's root if a page-wide
scan adds nothing. Drop both `describe.configure` timeouts.

## Acceptance

- [ ] The loaded run on the default timeout fails before the change,
      with scan times recorded.
- [ ] No spec in `app/e2e` raises its timeout for axe.
- [ ] The same loaded run passes with 0 failures after the change.
- [ ] Every palette still scans every screen it scans today.

## Outcome

(filled in before moving to done/)
