---
title: An old link does not open again
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261227-typed-text-survives-a-new-activity]
---

## Spec

Android keeps the link that started the app. It hands the same link to
each new activity until the user clears the app from the recent list.

Start the app with `monkeytasks:///journal`, go to Lists and type a
task. Then change the font size, or let Android kill the app. The app
comes back on the Journal, and the text waits under Add. On an API 35
emulator both changes did this on 2026-12-28.

The router cannot tell an old link from a new tap, because both give it
the same page. Comparing with the last page would break a shortcut that
the user taps twice. Take the link off the intent in the native activity,
once the router has read it.

## Acceptance

- [ ] After a link start, a font size change brings the draft back.
- [ ] The same holds after Android kills the app in the background.
- [ ] A second tap on the same link opens its page.

## Outcome
