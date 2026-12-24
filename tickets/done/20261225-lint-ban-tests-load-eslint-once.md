---
title: The lint ban tests load ESLint once
created: 2026-12-25
priority: normal
assignee: work-laptop
pr: 374
depends: []
---

## Spec

`app/scripts/lint/motion-bans.test.ts` and
`app/scripts/lint/theme-bans.test.ts` each give their tests a 60 s
timeout. Behind it sits a cold load of `eslint-config-expo/flat`
(about 840 ms, more under load) inside each test. Each `lint` call
builds a new `ESLint`. The timeout hides that cost and removes none
of it.

Apply the pattern from #373 (`writer-lint.test.ts`). Build one `ESLint`
with the real config through a top-level await at import. Warm its
config, then lint per test. The tests still lint with the real config,
so a ban that leaves the config still fails them.

Never raise a timeout. No per-test timeout and no `testTimeout` remain
for either file.

## Acceptance

- [x] Neither file sets a per-test timeout. No `testTimeout` covers them.
- [x] Each file builds one `ESLint` at import and lints per test.
- [x] 50 runs under 32 busy loops pass after the fix. Record the times before and after.
- [x] Breaking one ban in the config fails each file. Reverting passes.

## Outcome

Each file now builds one `ESLint` and warms its config through a top-level
await, as #373 does. No 60 s timeout remains.

Under 32 busy loops, the slowest test of a run took 3.4 s on average
before. The worst was 4.8 s, close to the 5 s default the timeout hid.
After, the average is 0.85 s and the worst 1.0 s. All 50 runs of both
files passed. Removing one ban from the config fails each file.
