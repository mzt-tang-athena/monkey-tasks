---
title: The Journal header drops the green focus ring
created: 2026-12-07
priority: low
assignee: work-laptop
pr: 341
depends: []
---

## Spec

On Android, the Journal header can take focus, and it gets first
focus when the page opens. Android then draws its default focus
highlight, a green ring, around it. The done-log lane saw it on
2026-12-07. The ring predates that change.

- Find which header view takes focus, and why.
- Stop the default ring. Either the view takes no focus, or it
  draws the app's own focus style.
- Keep keyboard and TalkBack order right: the header is still
  read, and focus still moves through the page.
- Check the other pages' headers for the same ring.

## Acceptance

- [ ] Emulator frames of the Journal open with no green ring.
- [ ] TalkBack still reads the header first.
- [ ] No other page header shows the ring.

## Outcome
