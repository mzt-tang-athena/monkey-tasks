---
title: One place lists all the text that waits
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

The app cannot show all the text that only this phone has. Before an
uninstall, the user has to open each screen and each task that ever took
text. PR 426 makes every phone reinstall once, and its key guide has
that search by hand.

The text sits in two stores in the app's private files:

- drafts, in `app/src/lib/drafts/draft-file.ts`: Add, a new note, a
  task's name and note, and an Inbox note
- Journal lines that wait, in `app/src/lib/journal/kept-lines.ts`

Settings, Sync counts neither. Its `Not sent yet` row counts only changes
for the sync server (`describeUnsent` in `app/src/lib/sync/format.ts`),
so it can say `Nothing waiting` while text waits.

Reproduction: type a line in Add, close it, and open Settings, Sync.

## Acceptance

- [ ] Settings, Sync shows how much text waits on the phone
- [ ] One screen lists each waiting text, and where it belongs
- [ ] A tap on one opens the place that can send or drop it
- [ ] With nothing waiting, the count says so
- [ ] A test fails when the list misses one kind of draft

## Outcome

(filled in before moving to done/)
