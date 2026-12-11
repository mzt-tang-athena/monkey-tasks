---
title: The alert stores survive a kill
created: 2026-12-10
priority: normal
assignee: omp
pr: 300
depends: [20261210-how-the-app-writes-the-vault]
---

## Spec

Step 4 of ADR `20261210-how-the-app-writes-the-vault`. It needs no
other step. Step 5's press files build on it.

`lib/alerts/json-store.ts` writes the whole file in place. A kill
mid-write leaves it torn. `readJson` then returns nothing, and the
app loses every record in it. Three stores use it today: the action
failures, the acked rings and the press claims. Step 5 retires the
press claims.

- Write a temporary file, then move it into place.
- expo-file-system deletes the target before an overwrite move. A
  read then falls back to the temporary file when the target is
  missing.
- The read drops a temporary file that does not parse.
- Export the write and the read as one helper. Step 5's press
  files use it, one file per key.
- The web preview keeps local storage, which has no torn write.

## Acceptance

- [x] A test stops a write while the temporary file is half
      written. The target's records survive.
- [x] A test removes the target, as an overwrite move does, and
      leaves the temporary file. The read finds every record.
- [x] Every store left on `json-store.ts` gets the new write.
- [x] The helper takes a file name, so a store of one file per key
      can use it. A test writes and reads two keys.

## Outcome

`lib/alerts/json-store.ts` writes a temporary file, then moves it onto
the target. When the target is missing, the read takes a whole
temporary file and moves it onto the target. The acked alerts, the
action failures and the press claims all use it. Step 5's press file
takes the same write.

- `json-store.test.ts` covers a second write and a torn write. It
  covers a torn temp, a torn target and two keys. Every step of a
  write has a kill test, and a kill in the move followed by a torn
  write.
- Each store keeps its records through a torn write, in its own test.
- Emulator: a tick wrote the acked store as temp then move. The
  inotify trace shows it. The app found a whole temp with no target.
  It dropped a torn temp. The store survived `kill -9`.
- A real kill timed inside a write did not happen. The write takes
  milliseconds, so the unit tests carry those steps.
