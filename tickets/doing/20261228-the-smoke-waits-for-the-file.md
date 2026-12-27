---
title: The release smoke waits for the file
created: 2026-12-28
priority: high
assignee: work-laptop
pr:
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

- [ ] A test shows the helper passing late and failing with its wait
- [ ] The five places use the helper and no longer sleep before a read
- [ ] The smoke prints the tick's time to the file
- [ ] The release smoke passes 3 times in a row

## Outcome
