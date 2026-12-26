---
title: Close the open dependency alerts
created: 2026-12-26
priority: high
assignee: work-laptop
pr: 384
depends: []
---

## Spec

Dependabot holds 17 open alerts on this repo. The earlier sweep merged
the safe bumps. Close the rest with real fixes. Where an upstream
package has to move first, leave the alert open and ticket it. Dismiss
nothing.

## Acceptance

- [x] The `ws`, `glob`, `zod` and `minimatch` alerts have no vulnerable copy left in a lockfile.
- [x] Delete `spike/b-evolu` if dead, else update it.
- [x] Every alert left open has a ticket that says why.
- [x] The full gate and one emulator Journal journey pass.

## Outcome

Eight of the 17 alerts close on merge. The other nine sit under
`react-native-svg`, in ticket
`20261226-react-native-svg-moves-off-css-select-5`. The one override moves
the `minimatch` under `@expo/fingerprint` to 11. The project fingerprint
came out the same with `minimatch` 10 and 11.
