---
title: The gate takes the template's heavy lock
created: 2026-12-24
priority: normal
assignee:
pr:
depends: [https://github.com/mzt-tang-athena/project-template/blob/main/tickets/open/20261224-heavy-lock-in-the-template.md]
---

## Spec

Design unit 2.2 of the verify program
(`docs/reference/design.md` in mzt-tang-athena/verify). It waits on a
proposal. The operator has not yet decided that the heavy lock lives in
project-template. Do not claim this ticket until that ticket ships.

The lock lives here today, in
`.claude/skills/verify-monkey-tasks/scripts/heavy.sh` and
`lock-holder.sh`. project-template ticket
`20261224-heavy-lock-in-the-template` moves it into the template as a
synced `scripts/heavy.sh`. This app then takes the synced copy:

- Run `make sync-template`, which brings in `scripts/heavy.sh`,
  `scripts/lock-holder.sh` and `scripts/test-heavy.sh`.
- `scripts/gate-prelude.sh`, `web-suite.sh`, `android-build.sh`,
  `android-release-smoke.sh` and `heavy-emulator.sh` source the synced
  script, not the copy in the skill folder.
- Delete `heavy.sh`, `lock-holder.sh` and `test-heavy.sh` from
  `.claude/skills/verify-monkey-tasks/scripts/`. Edit the Makefile
  targets that ran them. `test-heavy` runs the synced test.
- The lock file stays `/tmp/monkey-tasks-heavy.lock` on Linux. A
  worktree that holds the old copy then shares it with the new script.
- `heavy-emulator.sh` also sources `lock-holder.sh`, so it takes the
  synced copy. It keeps its own emulator lock, taken after the heavy
  lock, never before.
- `/tmp/monkey-tasks-e2e.lock` stays in this app. It guards the e2e
  default port.

A gate on the macOS laptop takes the lock through the template's
macOS path, so `MONKEY_HEAVY_LOCK=1` is no longer needed there. Drop it
from the notes that name it.

## Acceptance

- [ ] `scripts/gate.sh full` passes on the Linux home server.
- [ ] `scripts/test-release.sh` passes on the Linux home server.
- [ ] A job under an old worktree's copy and one under the new script
      serialize, because they share `/tmp/monkey-tasks-heavy.lock`.
- [ ] The skill folder no longer holds the three old files. Every
      Makefile target and script that named them still runs.
- [ ] `make test-heavy` passes.

## Outcome

(filled in before moving to done/)
