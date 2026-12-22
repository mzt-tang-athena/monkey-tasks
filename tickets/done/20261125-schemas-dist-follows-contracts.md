---
title: The schemas build follows the contracts checkout
created: 2026-11-25
priority: normal
assignee: work-laptop
pr: 347
depends: []
---

## Spec

`scripts/worktree-setup.sh` builds the schemas only when
`contracts/packages/schemas/dist` is missing. A merge that moves the
`contracts` submodule leaves the old build in place. Then tsc fails on
stale types until someone rebuilds by hand. Main hit this on
2026-11-25 after #224, and so did the Inbox lane.

A lane worktree can also move main's `contracts` checkout. Then main's
gate or a release runs on the wrong schemas.

- Rebuild the dist when the `contracts` commit differs from the one
  setup built the dist from. A stamp file in `dist` is one way.
- Make `scripts/gate.sh` and `scripts/release.sh` refuse to run when
  `git submodule status` shows a `+` for `contracts`. Name the fix.

## Acceptance

- [x] After a `contracts` bump, setup rebuilds the dist by itself.
- [x] An unchanged `contracts` skips the build.
- [x] The gate stops on a drifted `contracts` and names the fix.
- [x] The release stops on a drifted `contracts` too.

## Outcome

Done in PR 347, with ticket 0077. 0077 removed the submodule and the
dist build, so a "contracts bump" is now a schemas version bump in
`app/package-lock.json`. The stale build moved to `node_modules`: a
pull that bumps the version keeps the old package until `npm ci`.

- `scripts/check-modules.mjs` compares `node_modules/.package-lock.json`
  with `package-lock.json`. It names the drift and the fix,
  `npm ci --prefix <dir>`. It replaces the stamp file and the
  `git submodule status` check.
- `scripts/worktree-setup.sh` runs `npm ci` in the root or `app` when
  the linked modules do not match the lockfile, and skips a match.
- `make ci` runs `check-modules` on `app` first, so a full gate stops.
- `scripts/release.sh` blocks on stale `app` modules.
- A lane can no longer move main's schemas. Its `npm ci` unlinks the
  shared hard links before it writes.

Proof: `scripts/test-check-modules.sh` has 16 assertions.
`scripts/test-release.sh` has a stale modules case, and it fails
against the old `release.sh`. A scratch worktree linked main's old
modules, and setup reinstalled both folders. A second run skipped.
