---
title: A message leaves the last row of a list clear
created: 2026-12-29
priority: normal
assignee:
pr:
depends: [20261228-a-failed-save-shows-after-the-sheet-closes]
---

## Spec

The message for text that is not saved floats above the tab bar until the
user acts on it. It covers the last rows of a long list, and no scroll
brings them clear. The Journal and the Inbox note page already add the
height from `ToastFloor` to their bottom padding.

Lists, the board, the Planner and the Inbox grid each set their own
padding. Give them one shared source for that room.

## Acceptance

- [ ] The last row of each page scrolls clear of a message.
- [ ] The padding goes when the message goes.
- [ ] A browser test covers each page at 320 px.

## Outcome
