---
title: react-native-svg still pins css-select 5
created: 2026-12-26
priority: low
assignee:
pr:
depends: []
---

## Spec

Nine `domutils` and `css-what` Dependabot alerts stay open. All sit under
`react-native-svg`, which asks for `css-select@^5.1.0` in 15.16.0 and in
the newest 15.16.2.

The patches are `domutils` 4.1.0 and `css-what` 8.1.0. Only
`css-select` 7 asks for both. It ships as ESM only, on `domhandler` 6.
`css-select` 6 still asks for the vulnerable ranges.

No override for now. `react-native-svg` calls `css-select` only from its
`react-native-svg/css` entry. The app imports only `Svg` and `Path`. No
app test or e2e run would exercise an override. The app bundle does not
load the vulnerable code either.

Move when a `react-native-svg` release asks for `css-select` 7 or drops it.

## Acceptance

- [ ] `npm ls domutils css-what` in `app/` shows no vulnerable version.
- [ ] No Dependabot alert for `domutils` or `css-what` stays open.

## Outcome
