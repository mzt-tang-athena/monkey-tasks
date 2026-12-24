---
title: The writer lint test holds under load
created: 2026-12-23
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

`app/src/lib/vault/writer-lint.test.ts` hits Vitest's 5 s timeout
under load. Local gate runs for #335, #336 and #339 saw it. No CI run
has it yet. Each test builds a new `ESLint` on the app's full config
and lints one probe text.

Suspected cause, a guess: each new `ESLint` loads the config and the
TypeScript parser from cold. A loaded box stretches that past 5 s.

Reproduce on demand: run the file 50 times while 8 busy loops load the
CPU, or beside a full gate. Record each test's time and each timeout.
A CPU profile of one test shows where the time goes.

Remove the cost the profile names. For example, share one `ESLint`
across the file. The test must still lint with the real config, so a
change to that config still breaks it. Never raise the timeout.

## Acceptance

- [ ] The loaded run times out before the fix, at a recorded rate.
- [ ] A profile names the cost.
- [ ] The same loaded run passes 50 of 50 after the fix.
- [ ] The test still fails when the import rule leaves the config.
- [ ] No `testTimeout` and no per-test timeout cover the file.

## Outcome

(filled in before moving to done/)
