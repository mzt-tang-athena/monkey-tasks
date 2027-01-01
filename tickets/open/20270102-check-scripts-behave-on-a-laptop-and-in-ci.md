---
title: The check scripts behave on a laptop and in CI
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

Four gaps in the scripts that builders run. Paths without a folder are in
`.claude/skills/verify-monkey-tasks/scripts/`.

- **A surprise native build.** With no cached base APK, `android-apk.sh`
  starts the full build on its own. It takes the machine for a long time.
  Refuse, and say to pass `--full`.
- **Tests CI does not run.** The docs job runs the idle watcher test.
  `test-android-cleanup.sh` and `test-android-launch-ready.sh` run only in
  a local gate. PR 428 fixed all three.
- **Cleanup's own job.** No test checks that `android-cleanup.sh` stops
  the emulator it started, or that it leaves another one alone. With
  `stop_emulator` replaced by `true`, the test passes.
- **macOS dates.** `scripts/check-records.sh` uses GNU `date -d`, so on a
  Mac every dated record fails without GNU tools first on the path.
  project-template owns that script. Fix it there, then run
  `make sync-template`.

`test-heavy` also fails on a Mac. Ticket
`20261224-gate-takes-the-template-heavy-lock` replaces it.

## Acceptance

- [ ] A cache miss without `--full` exits with an error and builds nothing
- [ ] A tagged commit still builds in full when asked
- [ ] CI runs the cleanup and launch tests
- [ ] A test fails when cleanup leaves its emulator running
- [ ] A test fails when cleanup stops another process
- [ ] `check-records.sh` passes on a Mac with the system `date`

## Outcome

(filled in before moving to done/)
