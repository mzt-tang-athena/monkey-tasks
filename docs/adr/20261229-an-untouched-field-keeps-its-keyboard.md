# An untouched field keeps its keyboard

- **Status:** accepted
- **Date:** 2026-12-29

## Context

On Android, a field that opened with the keyboard could ignore all
typing. The cause sits between React Native 0.88 and Android.

1. React Native attaches the field. `autoFocus` asks Android to connect
   the keyboard, as session 0.
2. In the same batch, React Native writes the field's empty text over
   its empty text. Android answers with a new session, number 1.
3. The two messages reach the keyboard by different roads. When the
   second arrives first, the keyboard has no connection to renew and
   drops it.
4. The keyboard types into session 0. The field is on session 1 and
   refuses every key. It says nothing.

The Journal line has a second route to the same write. It places its own
cursor, and React Native sends the text again with that command.

A field with text in it has no such write. React Native always sends the
first text, so no prop turns the write off. React Native runs a
`focus()` call before it attaches the field, so the app cannot focus
later from JavaScript.

React Native has the fault as
[issue 61352](https://github.com/react/react-native/issues/61352).
[Pull request 61354](https://github.com/react/react-native/pull/61354)
proposes a fix. It has no review yet.

We looked at a patch to React Native. The app uses its prebuilt Android
library, so a patch means that every build compiles React Native too.

## Decision

`app/modules/first-letters` extends React Native's own text field
manager. It has one rule. It drops a write when the new text is empty,
the field is empty, and nobody has typed in it. Every other write goes
to React Native.

The rule covers both routes. `updateExtraData` brings the field's first
text. `receiveCommand` brings the cursor with its text. The module drops
that text and passes the cursor on.

`updateExtraData` also sets the line break strategy, so the module sets
that itself. It copies nothing else.

A config plugin adds the module's package before React Native's, since
the first package with a manager wins. The plugin edits
`MainApplication`.

### Builds share one folder

Every checkout builds in `apk-builder`, with the module or without it.
Prebuild used to edit the native project that the last build left there.
An edit from one checkout would then break the next.

`android-build.sh` now makes a new native project from Expo's template
for each build. It keeps only the compiled outputs, so a build stays
fast. It deletes the project's sources when it ends. The script in a
checkout from before this change finds an incomplete project, and Expo
makes a new one. `test-android-build.sh` runs those orders.

A release builds in its own checkout with `CLEAN=1`. That now deletes
`app/android` first, so nothing from an earlier build reaches a release.

## Consequences

The module covers every text field in the app. No JavaScript changes.

It relies on five members of React Native. `first-letters.test.ts` holds
a hash of each one and fails when an upgrade changes it. The build fails
when `MainApplication` or a class the module names has moved.

## When the module can go

Look when that test fails, or when a React Native release names the issue
or the pull request.

1. Delete `app/modules/first-letters` and its line in `app/app.json`.
2. Build with `android-build.sh`. It starts from a new native project.
3. Run `journeys/android-first-letters.sh`. Its keyboard
   starts one second late, so the old fault shows on every turn.
4. If it passes, commit the deletion. If it fails, put the module back.
   Read the changed lines, then record the new hashes.
