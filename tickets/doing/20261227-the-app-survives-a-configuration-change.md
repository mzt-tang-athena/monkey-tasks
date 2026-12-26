---
title: The app survives a configuration change
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 387
depends: []
---

## Spec

Change Android's display size while the app is open, then tap a tab. A
"Something broke" dialog says "The imperative router is unavailable
before the first render has finished". Every later tap on a tab fails
the same way, until the app restarts. It happened in 8 of 8 tries on
`main` at 98932fa5, on an API 35 emulator. The builder of PR 386 found
it.

Android destroys and recreates an activity when a setting changes that
the activity does not declare in `android:configChanges`. The app must
keep working after that.

- Find which changes trigger it. Try display size, font size, dark
  mode, language, rotation, split screen and folding. Also kill the
  process and restore the activity.
- Font size and dark mode matter most. Dark mode can switch by itself
  in the evening.
- Find why the router stops working, and fix it there. Do not catch
  the error.
- Type in the Journal, capture and the task editor, then make each
  change that recreates the activity. The text should stay. Lost text
  gets its own ticket.

## Acceptance

- [ ] The PR lists each change and says if it recreates the activity.
  It says if a tab tap works after it, before and after the fix.
- [ ] After each of those changes, a tap on a tab opens it.
- [ ] An existing emulator journey fails on `main` for this bug and
  passes on the fix. No new CI job.
- [ ] The PR says what happens to typed text in the Journal, capture
  and the task editor. A loss has its own ticket.

## Outcome

(filled in before moving to done/)
