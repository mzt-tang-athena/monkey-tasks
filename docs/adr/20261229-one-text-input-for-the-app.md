# One text input for the app

- **Status:** accepted
- **Date:** 2026-12-29

## Context

Letters typed inside a task's note came out reversed on Android. A sheet
draws through `Overlay`, which passes its content to `OverlayHost` in a
layout effect. The content lands one commit after the state change.

After a key, React Native's field renders at once with the old `value`.
It reads that as a refusal and writes the old text to the phone. The new
text follows one commit later. Each write replaces the whole text, and
Android then moves the cursor by the ratio of the two lengths. The pair
puts the cursor one place back. A cursor at the end stays there.

We looked for a way to pass the content on in the same commit. React
renders the host before the effect runs, and a render may not set
another component's state. React Native 0.88 has a `createPortal` in its
renderer, but it replaces the content of a whole native surface. The
`react-native` package does not export it. A native portal would be a
new dependency.

## Decision

Every field uses `TextInput` from `components/ui/text-input.tsx`. It
shows the typed text for one commit, then shows its owner's `value`
again. The owner's answer has arrived by then, so nothing goes back to
the phone. ESLint bans React Native's `TextInput` elsewhere.

The Journal line keeps React Native's field. No sheet holds it, and it
places its own cursor on the commit that carries the text.

## Consequences

An owner that trims, refuses or replaces the text still decides what the
field shows. It must answer during the change event, as any controlled
React Native field needs. An answer after an `await` loses keys. No
owner in the app does that.

An `Overlay` inside another overlay adds a commit. A field whose owner
sits above both would show the old fault. No field does that today.
Other content in an overlay still arrives one commit late.
