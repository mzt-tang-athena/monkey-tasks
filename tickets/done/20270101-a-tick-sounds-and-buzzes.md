---
title: A tick sounds and buzzes
created: 2027-01-01
priority: normal
assignee: work-laptop
pr: 420
depends: []
---

## Spec
Marking a task done draws a short burst. The operator wants it to feel
good too: one light vibration and one short, soft sound with each tick.

- The vibration is Android's own "confirm" effect. It follows the phone's
  touch feedback setting.
- The sound stays silent when the phone is on silent or vibrate. It
  follows Do Not Disturb as far as Android lets it.
- It never pauses, lowers or stops music or a podcast.
- Settings has one choice, Tick sound: Wood, Drop, Chime or Off. It
  starts on Wood, and a tap on a sound plays it once.
- Off stops the sound only. The vibration has no switch in the app.
- Only a press that marks a task done plays. An untick, a sync, a reload
  or a tick from another device plays nothing.

Every tick control already goes through `useTickBurst(done)`, so both
hang on that one hook. ADR `20261116-completion-celebration` turned a
haptic down for version 1.0. Amend it with the new decision.

## Acceptance
- [x] Each tick surface in the ADR's table plays once per own tick
- [x] An untick and a sync play nothing
- [x] Each choice plays its own sound, and Off still vibrates
- [x] A tap on a choice plays it once
- [x] The choice survives a restart, and a bad saved value gives Wood
- [x] A player that fails does not stop the tick
- [x] On an emulator, a tick vibrates once and plays once
- [x] On silent and on vibrate, the sound does not play
- [x] Another app's playback keeps its audio focus
- [x] The web app shows no error

## Outcome
Each tick now gives one vibration and one sound, and a muted phone stays
quiet. Both start in `useTickBurst`, ahead of the burst, so every tick
surface has them. Settings has the Tick sound choice.

A small local module, `app/modules/tick-feedback`, plays both. It adds no
package. Android mutes the sound's stream on silent and on vibrate. Do
Not Disturb follows the phone's own rules. All three modes muted it on
the Android 15 emulator. The ADR amendment has the cases that do not, and
the routes we turned down.

A release build on an emulator passed all 25 steps of
`android-tick-feedback.sh`. It counts plays in Android's own logs:

- Each sound had the interface sound tag and reached the mixer
- The first tick after a cold start sounded
- 13 fast presses gave 7 sounds and 7 vibrations, one for each tick
- A tick made outside the app played nothing
- Off still vibrated, and it stayed chosen after a restart

In a separate check on an earlier build of this branch, another app
played music. It kept its audio focus while two ticks played over it.

Reduced motion stops the burst only. The vibration and the sound play on.

Only a real phone can show how the two feel and sound. The emulator does
not show the delay of a speaker or a Bluetooth headset. Nor does it show
a phone maker's own sound modes.

The changelog lines are under 1.6.0, because this ships after 1.5.3.
