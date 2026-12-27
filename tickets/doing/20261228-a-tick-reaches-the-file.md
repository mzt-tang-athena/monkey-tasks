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

## Design

Nothing here has code yet. The build waits for the coordinator.

### The cheap half

One read can go. The tick reads the note, then `patchTaskNote` reads it
again. The tick can hand over the text it holds. The compare before the
write stays, so a change from elsewhere still reads fresh.

The first read stays, because it tells a repeated tap from a new one. The
compare stays, because it protects another writer's change. The lane
stays, because it keeps one writer at a time.

| App log to file, seconds | Ticks | Median | p90 | Worst |
| --- | --- | --- | --- | --- |
| Calm, three reads | 33 | 0.12 | 0.23 | 0.74 |
| Calm, two reads | 33 | 0.09 | 0.26 | 0.45 |
| Loaded, three reads | 22 | 0.64 | 1.82 | 2.14 |
| Loaded, two reads | 22 | 0.65 | 1.14 | 1.35 |

Host load ran from 2 to 12 calm and 54 to 142 loaded. The two builds
took turns in blocks of 11. The calm median gains about 20 ms, and the
loaded median gains nothing. The loaded tail looks shorter, on too few
ticks to trust. This half does not close the window.

### Keep the request at the tap

`useVaultMutation` writes a record in `onMutate`, before the row changes.
A tick the screen shows then always has a record. The window ends
before the screen shows the tick. The record holds:

- the vault root, the write's label and its variables
- each note the write touches, with the text the row showed
- the time of the tap

The write drops its record when it lands. It also drops it when it fails
and the app shows the failure. A prototype record took 1.7 ms at the
median and 5.9 ms at worst, calm. Loaded, it took 5 ms and 16 ms.

The write must stamp `completed` with the tap's time. The row's text then
equals the bytes on disk, so a second tap on one note builds on the first.

### Replay at the next start

Replay runs in the lane, after the torn note heal, oldest record first.
It checks every note of a record before it writes any.

| The note now | Replay |
| --- | --- |
| Holds the state the tap asked for | Drops the record and says nothing |
| Holds exactly the text the tick started from | Runs the same write |
| Holds anything else, or has gone | Writes nothing and tells the user |

A repeating task runs `completeTask` again. It already finds a next note
that exists, so replay makes no second one.

A refused replay shows one notice on the list, with Open and Dismiss. It
reads "Not saved: done on <name>. The note no longer matches what you
ticked. Nothing changed." It offers no Retry. The row shows what
the file holds.

Three limits remain:

- The record survives a killed app. It does not survive a power cut,
  because the file store does not flush to disk.
- A note that changed and changed back reads as unchanged.
- A full disk keeps no record, and the tick runs as it does now.

### Swipe from recents

The emulator ran with animations off, so the recents card drew in time.

| Calm, swipe after the tick | Task left recents | Process killed after the tick | Lost |
| --- | --- | --- | --- |
| 1 s | 5 of 5 | 1.19 to 1.25 s | 0 |
| 2 s | 4 of 5 | 2.21 to 2.25 s | 0 |

Each of those 9 ticks reached the file within 0.41 s, before the swipe.
Android killed the process about 0.2 s after each swipe. Under load the
swipe removed nothing in 10 tries, so those prove nothing about a loss.

A second loaded run removed the task by command,
`cmd activity stack remove`, at load 18 to 27.

| Loaded, removal after the tap | Task left recents | Kill logged | Lost |
| --- | --- | --- | --- |
| 0 s | 3 of 3 | 0 | 0 |
| 0.5 s | 3 of 3 | 0 | 0 |
| 1 s | 4 of 4 | 0 | 0 |
| 2 s | 4 of 4 | 1 | 0 |

Removing the task did not kill the process in 13 of 14 tries, and the
write then finished. The file took 0.17 to 1.73 s. No swipe or removal
here lost a tick. A loss needs a kill before the file lands.
The force-stop runs above show that loss.

### Writes that share the window

These change the screen before the file, through the same lane: tick,
change, delete, reorder, restore, evergreen and clear completed. One fix
in `useVaultMutation` covers them. Each write names its notes, and
replay calls its own `run`.

The second write measured was a delete, calm, 10 times. The file went
0.05 to 0.08 s after the tap. It went 0.01 to 0.03 s after the lane ran.
A delete reads once before it removes, so its window is shorter. Loaded,
the file went 0.16 to 0.35 s after the tap in 8 tries. It went 0.05 to
0.24 s after the lane started.

The editor, capture and Inbox notes wait for the file before they close.
The Journal keeps its own lines. A reminder button has its press file.

### The file store and #394

Share the store. The Journal, the press files and #394 all use
`lib/alerts/json-store`. Kept writes take their own prefix and module,
and touch no file in `lib/drafts`. A draft is text to show again, but a
kept write is an order to run, so they stay apart.

### What the build must prove

- A kill at every step, with `lib/vault/killable-device.ts`
- A note changed between the kill and the next start stays untouched
- The sync model knows the replay writer
- An ADR, since this adds a writer at the start
