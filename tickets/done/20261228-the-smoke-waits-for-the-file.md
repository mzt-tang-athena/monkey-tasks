---
title: The release smoke waits for the file
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 396
depends: []
---

## Spec

The release smoke reads vault files after a fixed wait. A slow write then
fails a good build, as one tick check did. Five places do this. They are
the tick, the delete, the journal line, the food line and the composer
save. Make each one wait for the file to hold what it expects, through one
shared helper. A failure says how long it waited. Print the time from the
app's tick log to the file, so a slow tick shows without a failed run.

## Acceptance

- [x] A test shows the helper passing late and failing with its wait
- [x] The five places use the helper and no longer sleep before a read
- [x] The smoke prints the tick's time to the file
- [x] The release smoke passes 3 times in a row

## Outcome

`smoke-wait.sh` holds `expect_file`. It polls for up to 20 s. A pass and
a failure both print how long it waited, and a pass over 2 s says slow.
The smoke ran on a Mac, on an APK built from `f693d0ba`.

The first set at `46d5ffac` was not 3 in a row. Two runs passed, and the
third stopped at `adb root` during launch. PR 396 also fixes that, under
`20261227-a-fresh-launch-stops-before-its-install`.

| Run at `8e79005a` | Result | Checks | Tick to file |
| --- | --- | --- | --- |
| 1 | pass | 52 | 0.07 s |
| 2 | pass | 52 | 0.25 s |
| 3 | pass | 52 | 0.08 s |

The v1.5.0 release has the same tick window. Its row shows done, then
the app reads the note twice and writes it, with nothing recorded first.
It has no torn write heal either.
