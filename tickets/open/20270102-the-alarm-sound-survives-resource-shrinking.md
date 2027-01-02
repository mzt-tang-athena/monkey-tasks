---
title: The alarm sound survives resource shrinking
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

Resource shrinking is off in our builds. Turning it on can remove the
alarm sound from the APK, and reminders then lose their sound.

The `expo-notifications` plugin in `app/app.json` copies
`assets/sounds/alarm.wav` to `res/raw`. The app and the library find it by
name at run time (`ALARM_SOUND` in `app/src/lib/notifications.ts`), which
a shrinker cannot follow. No keep rule names it.

PR 420 measured this for its own sounds. Its code also finds them by
name. A shrunk build without a keep file held none of them. Its keep file
names only those three. Nobody has listed `raw/alarm` in a shrunk build,
so check that first.

Reproduction: build a release with
`-Pandroid.enableShrinkResourcesInReleaseBuilds=true` and list the files
in the APK.

## Acceptance

- [ ] The Outcome says whether a shrunk build without a rule keeps
      `raw/alarm`
- [ ] A shrunk build holds `raw/alarm`
- [ ] A check fails when it does not

## Outcome

(filled in before moving to done/)
