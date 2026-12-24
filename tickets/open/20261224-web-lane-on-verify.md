---
title: The web lane runs on verify
created: 2026-12-24
priority: normal
assignee:
pr:
depends: [https://github.com/mzt-tang-athena/verify/blob/main/tickets/open/20261224-web-launch-doctor-run-cleanup.md]
---

## Spec

Design unit 1.2 of the verify program
(`docs/reference/design.md` in mzt-tang-athena/verify). verify is the
shared verification package. Its `verify web launch`, `doctor`, `run`
and `cleanup` generalize the web scripts that live in
`.claude/skills/verify-monkey-tasks/scripts/`. Move this app's web lane
onto them.

Wait for two things first. The verify ticket in `depends` has to ship in
a released version. The Node 26 move (PR #358) has to land, because the
package needs Node 26.

- Add `verify.config.ts`, an adapter beside the `package.json` that
  installs verify. It names the web build and start commands, the clock
  pin, the viewports and the routes. Its `ready.handle` replaces the
  render probe in `probe.mjs`. It may import the app's own test data,
  such as `TODAY`.
- Move the `__vault` hook check from `probe.mjs` into `app/e2e/vault.ts`.
  The helper throws a named error when the build lacks the hooks.
- Delete `launch.sh`, `doctor.sh`, `drive.sh`, `cleanup.sh`, `probe.mjs`,
  `env.sh` and the skill's `verify.config.ts`. The verify config builder
  extends the app's `app/e2e/playwright.config.ts`, so `motion.ts` stays
  the one place that marks a journey to run once.
- Update `SKILL.md` to the `verify web` commands, and edit any Makefile
  target or script that called a deleted file.
- Install `@mzt-tang-athena/verify` with an exact pin. CI reads the
  package with `GITHUB_TOKEN` and `packages: read`, as it does for
  `@mzt-tang-athena/*` today.

Keep out of this ticket: the two `waitForTimeout(300)` calls in
`task-editor.journey.ts`. `20261221-e2e-waits-on-events` removes them in
its own PR, once this one has landed.

## Acceptance

- [ ] `npx playwright test --list` gives the same tests and projects on
      base and head.
- [ ] The resolved Playwright config matches on base and head, except
      the evidence paths.
- [ ] The doctor negatives hold in the app. An edit after launch makes
      doctor warn stale. A busy port that is not ours stops the launch.
      Cleanup leaves a foreign process on the port alive.
- [ ] The 5 web journeys pass.
- [ ] The skill folder no longer holds `launch.sh`, `doctor.sh`,
      `drive.sh`, `cleanup.sh`, `probe.mjs`, `env.sh` or
      `verify.config.ts`. `SKILL.md` names the `verify web` commands.

## Outcome

(filled in before moving to done/)
