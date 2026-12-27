---
title: A tick reaches the file
created: 2026-12-28
priority: high
assignee: work-laptop
pr: 395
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

- [x] The failed run's write time comes from its own evidence
- [x] At least 30 calm ticks have a median and a worst case
- [x] At least 30 ticks under host load have a median and a worst case
- [x] A kill between the tap and the write has a recorded result
- [ ] The release smoke passes 3 times in a row on main and this branch

## Outcome

The app can lose a tick. The row shows ticked at the tap, and the file
gets it later. A force-stop in that time drops it for good.

The work stopped here for a decision, so nothing has a fix yet.

| Run, tap to file in seconds | Ticks | Median | Worst | Host load |
| --- | --- | --- | --- | --- |
| Calm, warm | 32 | 0.46 | 2.10 | 14 to 25 |
| Calm, first after a launch | 8 | 0.41 | 0.74 | 13 to 24 |
| Added load, warm | 32 | 0.49 | 1.24 | 29 to 151 |
| Added load, first after a launch | 8 | 0.29 | 0.64 | 32 to 66 |

The laptop has 10 cores and was never idle. The added load did not make
ticks slower. The calm run's first six ticks were its slowest. They took
0.9 s to 2.0 s after the app logged them.

| Force-stop after the app logged the tick | Tries | Lost |
| --- | --- | --- |
| Under 30 ms | 6 | 6 |
| 0.33 s | 2 | 1 |
| 1.0 s | 2 | 0 |

The force-stops ran under added load. A lost note kept its old text, and
none lost lines. In the calm run, 8 force-stops from 0.3 s to 3 s lost
nothing.

The failed smoke run logged the tick at 00:17:29.401 and the write at
00:17:32.196. The app logs that line before it writes. The delete step
removed the file later, so no modified time survives. Five older runs
logged the same gap at 0.05 s to 0.87 s.

Nothing saves a tick before the write. The write waits its turn in the
lane, then reads the note three times. The planned-write record starts
after those reads.
