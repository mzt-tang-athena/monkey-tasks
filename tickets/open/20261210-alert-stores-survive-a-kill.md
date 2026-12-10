---
title: The alert stores survive a kill
created: 2026-12-10
priority: normal
assignee:
pr:
depends: [20261210-how-the-app-writes-the-vault]
---

## Spec

Step 5 of ADR `20261210-how-the-app-writes-the-vault`. It needs no
other step.

`lib/alerts/json-store.ts` writes the whole file in place. A kill
mid-write leaves it torn. `readJson` then returns nothing, and the
app loses every record in it. Three stores use it today: the action
failures, the acked rings and the press claims. Step 4 retires the
press claims.

- Write a temporary file, then move it into place.
- expo-file-system deletes the target before an overwrite move. A
  read then falls back to the temporary file when the target is
  missing.
- The read drops a temporary file that does not parse.
- The web preview keeps local storage, which has no torn write.

## Acceptance

- [ ] A test stops a write while the temporary file is half
      written. The target's records survive.
- [ ] A test removes the target, as an overwrite move does, and
      leaves the temporary file. The read finds every record.
- [ ] Every store left on `json-store.ts` gets the new write.

## Outcome
