---
title: The app log names no task
created: 2026-12-28
priority: low
assignee:
pr:
depends: []
---

## Spec

`lib/breadcrumbs.ts` prints each breadcrumb to the Android log. A tick
and an open print the task's title. A write to an existing note prints
its file name. PR 394 stopped the name of a new note, because the user
had just typed it.

The crash report needs the names, and it stays in the app's own file.
The Android log does not need them. Two checks read them there:

- `android-release-smoke.sh` times a tick from its log line.
- `journeys/android-tick-fast-taps.sh` counts ticks and writes by name.

Print the kind to the log, and keep the detail in the ring. Give the two
checks another way to tell the rows apart.

## Acceptance

- [ ] After a tick, an open and an edit, the log holds no title.
- [ ] The crash report still names them.
- [ ] The smoke and the fast-taps journey still pass.

## Outcome
