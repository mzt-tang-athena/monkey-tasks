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

- [ ] The `ws`, `glob`, `zod` and `minimatch` alerts have no vulnerable copy left in a lockfile.
- [ ] Delete `spike/b-evolu` if dead, else update it.
- [ ] Every alert left open has a ticket that says why.
- [ ] The full gate and one emulator Journal journey pass.

## Outcome
