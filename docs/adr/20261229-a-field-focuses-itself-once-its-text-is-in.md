# A field focuses itself once its text is in

- **Status:** accepted
- **Date:** 2026-12-29

## Context

On Android, a field that opened with the keyboard could ignore all
typing. The cause sits between React Native 0.88 and Android.

1. React Native attaches the field. `autoFocus` asks Android to connect
   the keyboard.
2. In the same batch, React Native writes the field's empty text over
   its empty text. Android answers with a new keyboard session.
3. The two messages reach the keyboard by different roads. When the
   second arrives first, the keyboard has no connection to renew. It
   drops the message.
4. The keyboard types into the first session. The field is on the second
   and refuses every key. It says nothing.

The write happens on every opening. It loses letters only when the
keyboard starts late. On an emulator that was 4 to 6 of 60 openings of
Find a reference.

React Native has the fault as
[issue 61352](https://github.com/react/react-native/issues/61352).
[Pull request 61354](https://github.com/react/react-native/pull/61354)
proposes a fix. It has no review yet.

## Decision

On Android, a field asks for the keyboard after React Native has written
its first text. `useSelfFocus` calls `focus()` once, on the field's first
`onContentSizeChange`. The phone sends that event from the field itself,
when it lays the field out. The write is over by then, and the field is
on screen.

The shared `TextInput` and the Journal line use the hook. A screen still
passes `autoFocus` to `TextInput`, and the web still uses it. ESLint
refuses `autoFocus` in the two files that hold React Native's own field.
It already refuses that field everywhere else.

## What we tried

Each row counts openings on an emulator, in all nine fields that focus
themselves. The keyboard started 0, 1 or 3 seconds late.

| Way | Letters kept | Keyboard stayed hidden |
| --- | --- | --- |
| `onContentSizeChange` | 135 of 135 | 0 |
| `onLayout` | 54 of 54 | 7 |
| `autoFocus`, on time only | 45 of 45, all restarted | 0 |

We then kept the emulator busy. `onLayout` left the keyboard hidden on 9
of 16 openings. A `focus()` in an effect did so on 14 of 16.
`onContentSizeChange` did so on none of 16. React Native sends
`onLayout` from its own layout pass. We think the field may not be on
screen yet, so Android ignores the request for the keyboard.

- **A native module that drops the empty write.** It worked, with 45 of
  45 late openings kept. It replaced React Native's text field manager,
  needed a config plugin, and changed how every build starts. A hash of
  five React Native members guarded it. That is much to keep for one
  write.
- **A patch to React Native.** The app uses its prebuilt Android library.
  A patch means that every build compiles React Native too.

## Consequences

The keyboard appears about 20 ms later than before. The median went from
20 to 41 ms after the field mounts.

The phone asks JavaScript before the field takes focus. If JavaScript is
busy and the user taps another field in that moment, the first field
takes focus back once. We have not seen it.

### What it relies on in React Native

- The phone sends `onContentSizeChange` on a field's first layout. It
  does so for one line or many, and with or without text.
- React Native writes the first text before that layout.

An upgrade can break this in two ways.

- **The event stops, or comes late.** The field opens with no cursor and
  no keyboard. A tap still works. Anyone who opens a new task sees it.
- **The write moves after the event.** Letters go missing again, now and
  then. Nobody sees the cause.

Unit tests hold the hook's own rules, but they cannot see either change.
Run `journeys/android-first-letters.sh` after each React Native upgrade.
It fails when the keyboard stays hidden, when its session restarts, and
when a letter is missing. One turn of each field is enough, because
without the hook every opening of an empty field failed.

## When the hook can go

Look when a React Native release names the issue or the pull request.

1. Make `useSelfFocus` return its props unchanged on Android too.
2. Run `journeys/android-first-letters.sh` on that build.
3. If it passes, delete the hook and its lint rule, and give the Journal
   line `autoFocus`. If it fails, put the hook back.
