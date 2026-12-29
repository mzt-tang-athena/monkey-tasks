# Notes for agents working in this repo

Read `README.md`, then `docs/README.md`. Then read
[the shared agent rules](docs/reference/agent-rules.md). They hold the
workspace layout and the rules for any change that every home repo
shares. project-template owns that file, so edit it only there.

## Commands

- Set up a linked worktree with `scripts/worktree-setup.sh`. It links
  `node_modules`, reinstalls a folder whose lockfile moved, syncs Vale
  and ensures the Playwright browser the pinned runner wants.
- The web suite needs that browser too. Setup gets it for a worktree.
  In the main checkout, run `cd app && npx playwright install chromium`
  once, and again when `.playwright-version` moves.
- The template owns `.playwright-version`, so every repo runs one
  Playwright. `make sync-template` moves the `@playwright/test` pin to
  it; then run `npm ci` in `app/`.
- Run `scripts/gate.sh` before a PR. It runs the repo's checks and
  leaves a receipt for HEAD. The steps live in the `lint` and `ci`
  Makefile targets: `ci` adds tsc, eslint, vitest and the hook tests.
  Prose-only changes get `fast`.
- The web suite rides CI. CI runs e2e-web on every PR, and this public
  repo's runners cost nothing. A full gate leaves the suite out. The
  merge bar is the local receipt plus CI's e2e-web green (both shards) on the same
  head. `scripts/gate.sh full --web` runs the suite here, for when CI
  is down.
- A full gate runs in one capped heavy unit. It takes turns with a
  lane's build instead of sharing the box. `test-heavy.sh` proves the
  lock still queues.

## Rules for this repo

- `make check-pipes` refuses a shell pipe whose answer depends on timing
  or on `pipefail`: into `head`, `grep -q`, `grep -m`, `grep >/dev/null`,
  `cat >/dev/null`, or an `awk` or `sed` that stops. To test for a match,
  write `grep -q x < <(command)`. It skips the files project-template
  owns.
- A bullet fits one phone line, about 60 characters. Split or cut a
  longer one. `scripts/check-changelog.sh` enforces it for the
  changelog, which becomes the release notes.
- `make hooks` points Git at `.githooks/`, not the shared `hooks/`. Its
  commit-msg rejects co-author trailers. Its pre-commit runs ESLint,
  the changelog check and Vale on the staged files. Its pre-push runs
  the shared `hooks/pre-push`.
- Two docs checks run. `make check-docs` is this repo's Vale lint of
  the markdown a branch changed. `make check-doc-layout` is the shared
  check of the README sections, the docs index and every link.
