---
title: An Inbox note opens on Android
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 392
depends: []
---

## Spec

On a release APK, a tap on an Inbox note shows "That note is no longer
in Inbox." A `monkeytasks://note/<uri>` link does the same. The review
of PR #387 found it on main. v1.5.0, the last release, has the same
code.

An Android note uri holds escapes such as `%3A` and `%2F`. The note
screen gets the uri decoded more than once, so it matches no note.

Keep a route param unchanged on the way to the screen. Check every
route param that carries a uri or a title, on the writing and reading
side. Names with `%`, `&`, `#`, `+`, spaces, emoji and Japanese must
open. Links and reminders saved before must still open.

No check caught it. The release smoke never opens a note, so add that
step there.

## Acceptance

- [ ] A test with a real Android document uri fails on main and passes
- [ ] A tap on an Inbox note opens it on Android
- [ ] A `monkeytasks://note/` link opens it, with the app cold or warm
- [ ] A task link and a reminder tap still open the task
- [ ] The release smoke opens an Inbox note, types a line, goes back
      and finds the line in the note file

## Outcome
