---
title: The writer lint test holds under load
created: 2026-12-23
priority: normal
assignee: work-laptop
pr: 373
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

- [x] The loaded run times out before the fix, at a recorded rate.
- [x] A profile names the cost.
- [x] The same loaded run passes 50 of 50 after the fix.
- [x] The test still fails when the import rule leaves the config.
- [x] No `testTimeout` and no per-test timeout cover the file.

## Outcome

The cost was a one-time load. At idle the
first test took 1.5 s and each later test took 5 to 40 ms. A new
`ESLint` per test cost about 19 ms once the modules sat in memory.

A CPU profile of one cold lint put 800 of 1200 ms in the module
loader.

Loading the Expo lint config alone took 840 ms. It pulls in
TypeScript, the TypeScript ESLint parser and plugin, and the React
and hooks plugins. The first test body paid that load
against its 5 s budget, so whichever test ran first timed out.

Fix: the file builds one `ESLint` and loads the app config at module
load, as an import would. Each test then pays only its own lint. It
still lints with the real `eslint.config.js`.

On this 10-core laptop, 8 busy loops did not reproduce it. All 5
runs passed, with the first test at 1.8 s. 32 loops did. Then the
old and new files ran in turns, 50 times each, under 32 loops:

- Before: 39 of 50 runs timed out; first test mean 5.6 s, max 9.2 s.
- After: 50 of 50 passed; first test mean 0.8 s, max 1.2 s.
- Process wall time held at about 11 s in both.

With `writerPath` taken out of the config, the first test fails:
`expected [ 'import/no-restricted-paths' ] to include
'no-restricted-imports'`.

`scripts/lint/motion-bans.test.ts` and `theme-bans.test.ts` build an
`ESLint` the same way and hide the cold load with 60 s timeouts. They
need their own ticket.

PR #373.
