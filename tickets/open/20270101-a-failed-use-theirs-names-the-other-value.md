---
title: A failed Use theirs names the other value
created: 2027-01-01
priority: low
assignee:
pr:
depends: []
---

## Spec
Two devices rename one task, and you also change its list. Tap `Use
theirs`, and let that save fail, as on a full disk. Close the sheet. The
message says "Call Dad is not saved.", with the name you just gave up.
Your list is what waits.

Retry does the right thing. It saves the list and keeps the other
device's name. Only the words of the message are wrong.

`failedTasks` in the task editor's `lib/failed-tasks.ts` takes the name
from the session's draft. The draft keeps the typed name until the save
lands. The session's `taken` says which fields the user gave up.

## Acceptance
- [ ] After a failed `Use theirs`, the message has the other device's name
- [ ] Retry still saves the other change and keeps their name
- [ ] The test fails on main

## Outcome
(filled in before moving to done/)
