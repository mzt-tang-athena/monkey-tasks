---
title: The lint ban tests load ESLint once
created: 2026-12-25
priority: normal
assignee: work-laptop
pr:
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

- [ ] Neither file sets a per-test timeout. No `testTimeout` covers them.
- [ ] Each file builds one `ESLint` at import and lints per test.
- [ ] 50 runs under 32 busy loops pass after the fix. Record the times before and after.
- [ ] Breaking one ban in the config fails each file. Reverting passes.

## Outcome

(filled in before moving to done/)
