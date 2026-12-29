# An untouched field keeps its keyboard

- **Status:** proposed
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
manager. It overrides one method, `updateExtraData`. It drops the write
when the new text is empty, the field is empty, and nobody has typed in
it. Every other write goes to React Native.

The method also sets the line break strategy, so the module sets that
itself. It copies nothing else.

A config plugin adds the module's package before React Native's, since
the first package with a manager wins. The plugin edits
`MainApplication`. `android-build.sh` keeps that file between builds, so
it now builds in `apk-builder-2`. An older checkout keeps its own folder.

## Consequences

The module covers the fields that open empty. No JavaScript changes.

The Journal line still has the fault. It places its own cursor, and
React Native sends the text again with that command. The module does not
see the command yet.

It relies on four members of React Native. `first-letters.test.ts` holds
a hash of each one and fails when an upgrade changes it. The build fails
when `MainApplication` or a class the module names has moved.

## When the module can go

Look when that test fails, or when a React Native release names the issue
or the pull request.

1. Delete `app/modules/first-letters` and its line in `app/app.json`.
2. Delete `app/android` in the checkout and in `apk-builder-2`. Prebuild
   keeps an old `MainApplication`.
3. Build, then run `journeys/android-first-letters.sh`. Its keyboard
   starts one second late, so the old fault shows on every turn.
4. If it passes, commit the deletion. If it fails, put the module back.
   Read the changed lines, then record the new hashes.
