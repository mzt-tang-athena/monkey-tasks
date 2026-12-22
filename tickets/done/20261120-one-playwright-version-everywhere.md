---
title: One Playwright version across the repos
created: 2026-11-20
priority: normal
assignee: work-laptop
pr: 346
depends: []
---

## Spec

The repos share one Playwright browser cache at
`~/.cache/ms-playwright`. Each repo pins its own `@playwright/test`.
One repo's `playwright install` then prunes the build another repo
needs.

Two suites hit this on 2026-11-20. `monkey-budget` ran an install that
removed `chromium_headless_shell-1248`; a monkey-tasks gate then failed
mid-suite. The same class broke three gate runs earlier in the day.

The template already shares scripts byte for byte. Share the pin too:

- `project-template` owns a Playwright version, in its `package.json`
  or a file the shared scripts read.
- `sync-template.sh` lists it, so each repo's pin follows the template.
- The skills' setup checks the browser for that version, as
  monkey-tasks' `worktree-setup.sh` already does.

## Acceptance

- [x] The template names one Playwright version, with a reason.
- [x] A repo's sync moves its pin to match, proven on one repo.
- [x] A second repo's install no longer prunes the first's build,
      shown in a throwaway cache.

## Outcome

project-template #34 adds `.playwright-version` at 1.66.1 and lists
it in `scripts/template-files.txt`. Its ADR
`20261221-one-playwright-version` gives the reason. 1.66.1 is the
newest release on 2026-12-21, and both Playwright repos run it.
`sync-template.sh` now moves each tracked `@playwright/test`,
`playwright` or `playwright-core` pin to that version with
`npm install --package-lock-only --save-exact`. A dry run names the
pin and writes nothing.

This PR takes that sync. It moved `app/package.json` and
`app/package-lock.json` from 1.64.1 to 1.66.1, and touched no other
package. `scripts/worktree-setup.sh` now refuses a runner that differs
from `.playwright-version`, so a stale linked `node_modules` cannot
install another build.

One spec needed a fix for 1.66.1. In `sort-default.spec.ts`, "a saved
Due date survives the update" read the Today header across the page.
The pager still slides after `openMain`, and a neighbour's preview
shows its own Today header. Strict mode then found two. It failed 3 of
10 repeats on 1.64.1 and 9 of 10 on 1.66.1. It now reads the header
inside `pager-live` and passes 80 of 80.

The prune proof ran in a throwaway `PLAYWRIGHT_BROWSERS_PATH`. A
monkey-tasks lane installed its build, we deleted the lane, then
monkey-budget ran `playwright install chromium`:

- Before, on 1.64.1 and 1.62.1, monkey-budget's install deleted
  `chromium-1248` and `chromium_headless_shell-1248`.
- After, with a scratch monkey-budget clone synced to 1.66.1, both want
  build 1260, and `chromium_headless_shell-1260` stayed.

The same sync moved the monkey-budget clone's pin from `^1.62.1`. Its
51 e2e tests passed on 1.66.1. monkey-budget itself still pins
1.62.1. It needs its own sync, run twice the first time, and its setup
does not yet check the version. That is a follow-up ticket there.
