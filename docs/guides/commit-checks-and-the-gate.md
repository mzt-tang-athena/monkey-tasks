# Run the commit checks and the gate

This guide covers the checks that run before a commit and before a
pull request. The shared parts are in
[the toolchain guide](toolchain.md).

## Commit checks

Install the local hook once per clone:

```bash
make hooks
```

It points Git at `.githooks/`. The pre-commit hook runs ESLint on the
staged app code in `src`, `scripts` and `e2e`, and Vale on the staged
docs. An ESLint warning fails the commit. A staged `CHANGELOG.md` gets
the changelog check. The typecheck, the tests and the bundle stay in
CI. The commit-msg hook rejects co-author trailers. The pre-push hook
runs the shared `hooks/pre-push`.

A staged rename counts as a staged file. A ticket close moves the
ticket and edits it in one commit, so the hook must read it.
`make test-pre-commit` proves that it does.

The prose rules come from the shared `@mzt-tang-athena/vale-rules`
package. `make lint` runs `npx vale-rules sync` before Vale, which copies
the current rules into `.vale/styles/`. The pack holds the rule files.
The repo-specific suppressions stay in `.vale.ini` (ADR 0044).

`write-good` comes from the release zip in `.vale.ini`'s `Packages` line.
`scripts/sync-vale-packages.sh` fetches it once per version, and
`make lint` runs that script first.

`make check-docs` lints the markdown a branch changed, so the fast gate
stays quick. CI's docs job lints every tracked markdown file.

## The gate

`scripts/gate.sh` runs the CI steps here and leaves a receipt keyed by
HEAD in `~/.local/state/local-gate/`. It picks a mode from the changed
paths, and `fast` covers prose only.

A full gate runs in one capped unit on the heavy lock, so it takes turns
with a lane's build. `scripts/gate-prelude.sh` sets that up, so the gate
stays the template's copy. It leaves the web suite to CI, which runs
e2e-web on every PR and costs nothing here. `scripts/gate.sh full --web` runs
the suite here too, for when CI is down. The merge bar is the local
receipt plus CI's e2e-web green on the same head (both shards)
(ADR `20261126-ci-carries-the-web-suite`).

`scripts/pc-gate.sh <ref>` runs the full gate on the operator's PC in
about 3 minutes. It copies the receipt back under the same name. The ref
must be on origin. If the PC does not answer, the local gate runs instead
(ADR `20261127-pc-runs-the-heavy-gates`).
