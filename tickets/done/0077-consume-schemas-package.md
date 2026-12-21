---
id: 0077
title: Consume the schemas package and drop the contracts submodule
created: 2026-11-09
priority: normal
assignee: work-laptop
pr: 347
depends: []
---

## Spec

`app/package.json` reads `@monkey-tasks/schemas` from the contracts
submodule by file path. That carries three costs.

1. The app compiles TypeScript source out of a dependency, so
   `app/metro.config.js` keeps a custom resolver and a watch folder.
2. A schema change needs a manual submodule bump.
3. The pin is a raw commit, so nothing reports a stale consumer. The
   app once sat four commits behind and kept the old parser.

The registry path already works here. Ticket 0047 moves the Vale rules
to `@mzt-tang-athena/vale-rules` from the same registry. The repo has
`.npmrc` with the `@mzt-tang-athena` scope, and both CI jobs
authenticate with `NODE_AUTH_TOKEN`.

The published schemas package is
`@mzt-tang-athena/schemas@0.2.1`. It builds to `dist` and declares an
`exports` map. Metro 0.87 reads `exports`.

## Work

- `app/package.json`: depend on `@mzt-tang-athena/schemas@^0.2.1`.
- The 24 import sites in `app/src`: change the scope only, nothing
  else.
- `app/metro.config.js`: remove the resolver override, `watchFolders`,
  and the `contracts/node_modules` path.
- Root `package.json`: remove the `@monkey-tasks/schemas` dependency
  and the `test` and `typecheck` scripts that `cd` into `contracts/`.
  Contracts CI owns those checks now.
- `.github/workflows/ci.yml`: remove the submodule checkout step and
  the `CONTRACTS_TOKEN` reference.
- `git submodule deinit -f contracts`, `git rm contracts`, delete
  `.gitmodules`.
- `README.md`: remove the submodule instructions.
- ADR 0007: add a dated amendment at the bottom. Do not rewrite the
  original decision.

Land the dependency and the import swap first. Then remove the
submodule. Each commit must end in a state that builds.

Do not rename the package again. The scope names the org because
GitHub Packages requires it.

## Acceptance

- [x] `npm ci` at the root and in `app` needs no submodule
- [x] no TypeScript import names `@monkey-tasks/schemas`
- [x] `npx tsc --noEmit` passes in `app`
- [x] `npx vitest run` passes in `app`
- [x] `npx expo export --platform android` completes
- [x] `ci.yml` has no `CONTRACTS_TOKEN` and no submodule step
- [x] `contracts/` and `.gitmodules` no longer exist

## Outcome

Done in PR 347, with `20261125-schemas-dist-follows-contracts`.

- The app depends on `@mzt-tang-athena/schemas` `^0.10.0`. That is
  the build of `30b77c9`, the commit the submodule pinned, so the
  schemas did not change. The registry has 0.11.0 too. It changes the
  sync rows, so its bump belongs to the task database chain.
- 64 files changed scope only. `app/.npmrc` maps the scope, because
  npm in `app/` does not read the root `.npmrc`.
- Metro lost its contracts resolver, `watchFolders` and modules path.
  The package's `exports` map serves `.` and `./sqlite` from `dist`.
- The root lost the `file:` dependency and the two `contracts/`
  scripts. CI lost the submodule steps, `CONTRACTS_TOKEN`, the
  schemas test step and the root install that fed the `file:` path.
- Setup, the PC gate runner and the verify skill no longer touch
  `contracts/`. The e2e helper and the Android journeys run the
  package's `vault-check` bin.
- ADR 0007 has the amendment.

Proof: tsc, eslint and vitest (186 files, 2066 tests) passed here.
`expo export --platform android` completed. CI's code job passed with
`GITHUB_TOKEN` reading the package.

Left for later: contracts PRs 38 and 40 bring 0.12.0, which needs a
`^0.12.0` bump here. PR 40 also sets `engines.node` to `>=26`, so
that bump waits for this repo's move to Node 26.
