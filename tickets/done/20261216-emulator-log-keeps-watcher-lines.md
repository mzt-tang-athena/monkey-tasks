---
title: The emulator log keeps the idle watcher's lines
created: 2026-12-16
priority: low
assignee: omp
pr: 324
depends: []
---

## Spec

`android-launch.sh` starts the emulator with its output going to
`$LOGFILE` through `>`. The idle watcher appends to the same file.
A plain `>` writes at the emulator's own offset, not the end. Each
emulator write can then overwrite lines the watcher just added.
The cutover prep lane saw early watcher lines go missing.

Empty the log once, then open it to append for the emulator too.

A review found a second gap in the same launch. A fresh boot kept the
old watcher if its pid still lived. That watcher watches the dead
emulator's pid, so it exits soon after and leaves the new one alone.
A fresh boot now forgets the old watcher and starts its own.

## Acceptance
- [x] The emulator opens `$LOGFILE` to append
- [x] A fresh boot still starts with an empty log
- [x] A shell repro keeps both writers' lines
- [x] A fresh boot starts a new idle watcher

## Outcome
The launch empties the log, then the emulator appends.

| Open mode | Watcher line kept |
| --- | --- |
| `>` (before) | no |
| `>>` (after) | yes |
