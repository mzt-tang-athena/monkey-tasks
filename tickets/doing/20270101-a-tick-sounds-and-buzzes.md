---
title: A tick sounds and buzzes
created: 2027-01-01
priority: normal
assignee: work-laptop
pr:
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
- [ ] Each tick surface in the ADR's table plays once per own tick
- [ ] An untick and a sync play nothing
- [ ] Each choice plays its own sound, and Off still vibrates
- [ ] A tap on a choice plays it once
- [ ] The choice survives a restart, and a bad saved value gives Wood
- [ ] A player that fails does not stop the tick
- [ ] On an emulator, a tick vibrates once and plays once
- [ ] On silent and on vibrate, the sound does not play
- [ ] Another app's playback keeps its audio focus
- [ ] The web app shows no error

## Outcome
