---
title: The Android journeys ask the phone for every date
created: 2026-12-30
priority: normal
assignee:
pr:
depends: []
---

## Spec

Five journeys work out a date on the computer with `date -d`. That is
GNU `date`. The `date` that ships with macOS refuses `-d` and prints
nothing. The Mac setup in the `verify-monkey-tasks` skill installs GNU
`date` as `gdate`, so `date` stays the macOS one.

What an empty answer does in each, in
`.claude/skills/verify-monkey-tasks/journeys/`:

| Journey | Asks for | With an empty answer |
| --- | --- | --- |
| `android-journal-done.sh` | the day's title | goes on, and one check passes |
| `android-journal-header-focus.sh` | the day's title | goes on, and fails |
| `android-evergreens.sh` | the weekday, the first drop day | stops |
| `android-quests.sh` | today's label | stops |
| `android-reminder-actions.sh` | the next day | stops |

- `android-journal-done.sh` is the one that can pass a wrong app. It
  looks for a node whose text is the title. An empty title matches the
  first node with no text, at the top of the screen. The check that
  Done today sits under the title then always passes.
- The three that stop use `set -e`, so no check runs. They can't run on
  a Mac with this setup at all.
- `android-reminder-actions.sh` also turns a due time into seconds with
  `date -d`. Its first `date -d` stops it before that line.
- That line also reads the due time as Pacific/Auckland. That gives a
  wrong answer on a phone in another zone, such as one
  `phone_to_midday` has moved.
- `android-sync-client.sh` has a related fault. It reads the computer's
  clock with `date +%s%3N`, and macOS prints `3N` in place of the
  milliseconds. The script then stops on the sum.

Take each date from the phone, as `android-press-under-the-sheet.sh`
does. Android's `date` takes `-d @<seconds>`. In `scripts/android-env.sh`,
`phone_to_midday` moves the phone away from midnight and clock changes.
Call it before the app starts. After it, `phone_tomorrow` gives the next
day. Stop with a reason when an answer is not a whole date.

## Acceptance

- [ ] No journey calls `date -d` on the computer
- [ ] With macOS `date` first on `PATH`, each of the five runs to its end
- [ ] `android-journal-done.sh` fails when the day's title is missing
- [ ] `android-sync-client.sh` reads the clock skew on a Mac
- [ ] A journey stops with a reason when the phone gives no date

## Outcome
(filled in before moving to done/)
