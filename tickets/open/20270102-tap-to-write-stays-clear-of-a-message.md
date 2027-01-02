---
title: Tap to write stays clear of a message
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

The message for text that is not saved can cover "Tap to write" in the
Journal. A tap there lands on the message, so no line opens and the keys
that follow go nowhere. An emulator run on 1.6.0 test builds found it on
2027-01-02.

To see it on an emulator:

1. Fill the day until its last row sits just above the tab bar.
2. Leave text that the app cannot save, such as an edit to a task after
   another app deletes its note. The message shows `Copy text` and
   `Discard`.
3. Open the Journal. The message covers the "Tap to write" rule.
4. Tap where the hint should be. No line opens.

The user loses no saved text, and the message keeps its own text. The
user has to scroll the page or act on the message first.

`journal-screen.tsx` adds the message's height to the page's bottom
padding. That gives the page room to scroll, but the run's screenshot
shows the page at rest with the hint covered. Why the page did not move
up is not known yet.

`20261229-a-message-leaves-the-last-row-clear` covers Lists, the board,
the Planner and the Inbox grid. It counts the Journal as done.

## Acceptance

- [ ] With a message up, the Journal opens with "Tap to write" clear of it
- [ ] The hint stays clear when the message arrives on an open page
- [ ] A tap on the hint opens a line that takes the next key
- [ ] A browser test covers a day that is longer than the screen

## Outcome

(filled in before moving to done/)
