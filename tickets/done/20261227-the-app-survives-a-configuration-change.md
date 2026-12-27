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

- [x] The PR lists each change and says if it recreates the activity.
  It says if a tab tap works after it, before and after the fix.
- [x] After each of those changes, a tap on a tab opens it.
- [x] An existing emulator journey fails on `main` for this bug and
  passes on the fix. No new CI job.
- [x] The PR says what happens to typed text in the Journal, capture
  and the task editor. A loss has its own ticket.

## Outcome

expo-router moved from 58.0.24 to 58.0.35. Every tab now opens after
each change.

Font size, bold text, display size and language recreate the activity.
A launch that clears the task does too. Dark mode, rotation, split
screen and a fold-sized window do not. The app stays in portrait, so a
rotation changes nothing.

React Native mounts the new root before the old one unmounts. The old
router let that old root unbind the shared `router` that the new root
had just bound. On `main` a font size change broke the tabs in 15 of 20
tries. In the other 5 the old root went first. Expo tracks the bug as
expo/expo#51859.

The new router marks the web tabs off screen `inert`. `TabScene` hides
them, and Add takes the focus when an arrow key moves the tab.

The release smoke changes the font size six times. Capture and the task
editor lose typed text on a new activity, as they did before. The
ticket `20261227-typed-text-survives-a-new-activity` covers that. The
Journal keeps its line since PR 386.
