---
title: A tick reaches the file
created: 2026-12-28
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

One release smoke run failed its tick check. The check reads the note 2 s
after the tap. The app log of that run puts the tap at 00:17:29.401. It
puts the write at 00:17:32.196, which is 2.8 s later.

Three causes can explain it. The app is slow, a kill loses the tick, or
only the check is wrong. Time tap to file on the emulator, calm and
under host load. If the app is at fault, report the numbers before any
fix. If only the check is wrong, make it wait for `completed:`. Then fix
the same fixed wait in the other steps.

## Acceptance

- [ ] The failed run's write time comes from its own evidence
- [ ] At least 30 calm ticks have a median and a worst case
- [ ] At least 30 ticks under host load have a median and a worst case
- [ ] A kill between the tap and the write has a recorded result
- [ ] The release smoke passes 3 times in a row on main and this branch

## Outcome
