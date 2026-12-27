---
title: The app adopts schemas 0.13.1
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 388
depends: []
---

## Spec

The app pins `@mzt-tang-athena/schemas` `^0.13.0`. In 0.13.0 a Drop of
a refused change could blank its cell for good. Contracts #50 fixes
that in 0.13.1. The device now has an `acked` table. It holds the
newest change the server took for each cell. A Drop puts that value
back. Contracts ADR `20261224-one-bad-change-never-blocks-sync` has the
rules.

Move only the schemas package. No other package moves.

**The database.** Migration v4 runs on the phone's real database. It
adds `acked`, fills it from the pushed log, and clears the cursor. The
next sync then pulls everything. The phone holds one of these:

- a database from the app at main, on schemas 0.13.0
- a database from main before #382, on schemas 0.10.0
- no database, since release 1.5.0 has none

Upgrade each one. Hold unsent, held back and dropped changes in it. Kill
the upgrade at each step, reopen, and show that every change survives.
athena still runs schemas 0.11.0, so the full pull must work against
that server too.

athena sends at most 500 changes in one reply. The app asks once per
sync, so that full pull would stop short. Pull until a page is short.

**The text.** Settings says what Drop does to a held back change. Both
lines are wrong on 0.13.1:

- A pulled change can land as soon as the user drops it.
- A dropped push goes back to the server's value at once, with no sync.

A Retry can now fail on the phone. The card must then not say that the
server refused the change.

**The model.** `TaskSync.tla` has no parked change, Retry or Drop, so it
could not catch the 0.13.0 bug. Add them:

- a rule refusal, on the server and on a device
- the parked changes of each device
- the acknowledged change of each cell
- the Retry and Drop steps
- a rule that a cell shows the newest of its acknowledged and unsent
  changes
- a mutant with the 0.13.0 Drop, which must fail

Keep `check.sh --deep` within today's time, or say what it costs.

This change leaves the journal alone. PR #386 owns those files.

## Acceptance

- [x] `app/package.json` pins `^0.13.1`, the lockfile resolves 0.13.1,
  and no other package moves.
- [x] A 0.13.0 and a 0.10.0 database upgrade with every unsent, held
  back and dropped change kept.
- [x] A kill at each step of the upgrade loses nothing on the reopen.
- [x] The full pull after the upgrade works on the 0.11.0 fake server.
- [x] A pull of more than 500 changes ends in one sync.
- [x] A Drop of a refused push puts the server's value back, offline
  too, through the real sync client.
- [x] The held back text matches what Retry and Drop do.
- [x] That text reads well at 360 px.
- [x] A push that the phone refuses on Retry does not blame the server.
- [x] `TaskSync.tla` models refusals, Retry and Drop. The old Drop
  fails, and `check.sh --deep` matches.
- [x] An emulator run shows the Held back card on an upgraded database.

## Outcome

Only schemas moved, to 0.13.1. The app keeps every unsent, held back and
dropped change through the upgrade. A Drop puts the server's value back,
offline too.

- **Kills.** SIGKILL before each write of the upgrade lost nothing.
  That was 11 kills on a 0.13.0 database and 19 on a 0.10.0 one.
- **Full pull.** It works against the published 0.11.0 core. A blanked
  cell heals, because the app takes a new node id at each start.
- **Emulator.** A release build opened a 0.13.0 database at 360 dp. It
  showed three held back changes and dropped one offline. One sync with
  athena's own server code then brought it to change 626.
- **Pages.** The app stopped at 500 changes per sync. #320 fixed that
  on the task epic only, so the loop is new on `main`.
- **Text.** A dropped change that this app cannot read never lands
  later, so it has a third text.
- **Model.** It catches the old Drop. `check.sh --deep` went from 205 s
  to 370 s. The set that CI runs went from 57 s to 92 s.

Three limits stay open:

- Before the first sync after the upgrade, the phone knows only the
  values it sent. A Drop of another device's cell clears it until then.
- A rule that needs a cell from the next page holds back a good change.
  Retry lands it.
- The server stores an old change that breaks a rule, and names no
  refusal. Contracts `20261226-a-pull-takes-what-the-server-holds` has
  it, and `finding-stale-rule-change-splits-the-replicas` shows it.

athena must wait for an app release before its tasks server moves. The
PR lists what the server needs.
