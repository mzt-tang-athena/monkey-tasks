---
title: The emulator lock deadlocks a caller that holds it
created: 2026-11-24
priority: normal
assignee: work-laptop
pr: 334
depends: []
---

## Spec

`heavy-emulator.sh` ends in `exec flock -o
/tmp/monkey-tasks-emulator.lock "$@"`. A caller that wraps it in its
own `flock` on that file already holds the lock. The `exec` then waits
on the caller forever.

`heavy.sh` had the same trap for the heavy lock, and #210 fixed it
there. It reads `/proc/locks` with `lslocks` and walks its own
ancestry. When an ancestor holds the lock, it runs in place.

Do the same check for the emulator lock, in place, in
`heavy-emulator.sh`. `MONKEY_EMULATOR_LOCK_FILE` stands in for the
lock path, so a test never queues behind a lane's emulator. Add the
case to `test-heavy.sh` under `timeout`.

## Acceptance

- [x] A caller holding the emulator lock runs the job in place, with
      no second lock wait.
- [x] A stranger's lock still makes the job wait.
- [x] The test ends under `timeout` and uses its own lock file.

## Outcome

`heavy-emulator.sh` checks the emulator lock's holder before it
sources `heavy.sh`. When a parent holds it, the script runs in place
with one printed line. That run takes no unit and no heavy lock. A
wait on the heavy lock there would invert the lock order. The ADR
amendment of 2026-12-21 records that trade-off.

The ancestry check moved from `heavy.sh` into `lock-holder.sh`, which
both scripts source. It now resolves the lock path first, so a
relative or symlinked lock file still matches.

`test-heavy.sh` covers a parent, a grandparent and a stranger holding
the emulator lock, each under `timeout`, on its own lock file through
`MONKEY_EMULATOR_LOCK_FILE`. Against the old script the grandparent
case hangs until `timeout` kills it.

Not fixed: `heavy.sh`'s own in-place path still passes `--background`
to the job as an argument.
