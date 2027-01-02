---
title: The smoke and watcher tests catch more breaks
created: 2026-12-30
priority: normal
assignee:
pr:
depends: [20261230-lint-refuses-a-reader-that-quits]
---

## Spec

The review of PR 415 broke the scripts on purpose and found breaks that
no test catches. It also found gaps the pipe lint does not list. The
scripts are in `.claude/skills/verify-monkey-tasks/scripts/`.

**The idle watcher.** `test-android-idle-watch.sh` still passes in three
cases:

- The watcher ignores the idle limit and stops the emulator at once.
- On macOS, `script_running` loses the `grep -v` of its own pid. `pgrep`
  leaves its ancestors out there, so the watcher never sees itself.
- The watcher watches any live pid, so its idle limit can stop a process
  that is not our emulator. The review of PR 428 found this one. Today
  `ours` in `android-env.sh` guards the pid, and no test holds that.

**The release smoke.** `test-android-release-smoke.sh` compares a phone
that works with one that saves nothing. It misses these breaks:

- a looser match for the journal line or the food line
- a broken `alive`, crash log, nav bar or keyboard journey check

**The pipe lint.** `scripts/check-pipes.mjs` lets a reader pass behind
`nice`, `time`, `exec` or `timeout 0.5`. The ticket that added the lint
does not list these.

**A check for absent text.** Such a check passes when the command it
reads from fails and prints nothing. This is older than PR 415. An
example is `file_lacks` in `android-press-under-the-sheet.sh`: a note
that `adb` cannot read counts as a note without the text. The others are
`absent_run` and the `[[zzz` check in `android-journal-reference.sh`,
`app_left` in `android-inbox-edit.sh`, `draft_gone` in
`android-drafts.sh`, and the port checks in `android-launch.sh` and
`launch.sh`. Two more are `gone` and `is_open` in
`journeys/android-reminder-opens-its-task.sh`: when `adb` fails, `gone`
finds no note and `is_open` reports an open task.

## Acceptance

- [ ] a test fails when the watcher ignores the idle limit
- [ ] a test fails when the watcher watches a process that is not the
      emulator
- [ ] a test fails on macOS and Linux when the watcher counts itself as a
      running script
- [ ] a test fails when the journal or food match accepts a wrong line
- [ ] a test fails when the `alive`, crash log, nav bar or keyboard
      journey check cannot fail
- [ ] the lint refuses a reader behind `nice`, `time`, `exec` and
      `timeout 0.5`, or its known gaps name them
- [ ] a check for absent text fails when its command fails
- [ ] the Outcome names each place that keeps the old answer, and why

## Outcome
